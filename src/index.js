const JSON_HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
const COOKIE = "__Host-aster_session";
const SESSION_SECONDS = 60 * 60 * 24 * 14;
const encoder = new TextEncoder();

function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), { status, headers: { ...JSON_HEADERS, ...extra } });
}
function cookie(value, maxAge = SESSION_SECONDS) {
  return `${COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;
}
function readCookie(request, name) {
  const raw = request.headers.get("Cookie") || "";
  for (const part of raw.split(";")) {
    const i = part.indexOf("=");
    if (i >= 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return "";
}
function bytesToHex(bytes) {
  return [...new Uint8Array(bytes)].map(x => x.toString(16).padStart(2, "0")).join("");
}
async function sha256(value) {
  return bytesToHex(await crypto.subtle.digest("SHA-256", encoder.encode(value)));
}
function randomHex(length = 32) {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return bytesToHex(bytes);
}
async function passwordHash(password, saltHex) {
  const salt = new Uint8Array(saltHex.match(/.{2}/g).map(x => parseInt(x, 16)));
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: 310000, hash: "SHA-256" }, key, 256);
  return bytesToHex(bits);
}
function validEmail(s) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) && s.length <= 254; }
function validUsername(s) { return /^[a-zA-Z0-9_.-]{3,32}$/.test(s); }
function validPassword(s) { return typeof s === "string" && s.length >= 10 && s.length <= 128; }
function sameOrigin(request) {
  const origin = request.headers.get("Origin");
  if (!origin) return true;
  try { return new URL(origin).host === new URL(request.url).host; } catch { return false; }
}
async function currentUser(request, env) {
  const token = readCookie(request, COOKIE);
  if (!token) return null;
  const tokenHash = await sha256(token);
  const now = Math.floor(Date.now() / 1000);
  const row = await env.DB.prepare(
    "SELECT u.id,u.email,u.username,u.role,u.status,u.membership_plan,u.membership_expires_at FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>? AND u.status='active'"
  ).bind(tokenHash, now).first();
  if (!row || (row.role !== "owner" && row.membership_expires_at !== null && row.membership_expires_at <= now)) return null;
  return row;
}
function publicUser(user) {
  return { id: user.id, email: user.email, username: user.username, role: user.role, plan: user.membership_plan, expires_at: user.membership_expires_at };
}
async function issueSession(userId, env) {
  const token = randomHex(32);
  const now = Math.floor(Date.now() / 1000);
  await env.DB.prepare("INSERT INTO sessions(token_hash,user_id,expires_at,created_at) VALUES(?,?,?,?)")
    .bind(await sha256(token), userId, now + SESSION_SECONDS, now).run();
  return token;
}
async function handleApi(request, env) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const method = request.method;
  if (!sameOrigin(request)) return json({ error: "Origin not allowed" }, 403);
  if (method === "OPTIONS") return new Response(null, { status: 204 });
  let body = {};
  if (["POST", "PUT", "PATCH"].includes(method)) {
    try { body = await request.json(); } catch { return json({ error: "Invalid JSON body" }, 400); }
  }
  const now = Math.floor(Date.now() / 1000);

  if (path === "/api/health" && method === "GET") {
    try {
      await env.DB.prepare("SELECT 1").first();
      return json({ ok: true, service: "ASTER SIGNAL API", scanner_enabled: false });
    } catch { return json({ ok: false, error: "Database unavailable" }, 503); }
  }

  if (path === "/api/setup/owner" && method === "POST") {
    const configuredSecret = env.OWNER_SETUP_SECRET;
    const suppliedSecret = String(body.setup_secret || "");
    if (!configuredSecret || suppliedSecret.length < 24 || suppliedSecret !== configuredSecret)
      return json({ error: "Owner setup is not authorized." }, 403);
    const existing = await env.DB.prepare("SELECT id FROM users WHERE role='owner' LIMIT 1").first();
    if (existing) return json({ error: "Owner account has already been initialized." }, 409);
    const email = String(body.email || "").trim().toLowerCase();
    const username = String(body.username || "").trim();
    const password = body.password;
    if (!validEmail(email) || !validUsername(username) || !validPassword(password))
      return json({ error: "Use a valid email, username (3–32 characters), and password (at least 10 characters)." }, 400);
    const salt = randomHex(16);
    const hash = await passwordHash(password, salt);
    try {
      const result = await env.DB.prepare(
        "INSERT INTO users(email,username,password_hash,password_salt,role,status,membership_plan,trial_started_at,membership_expires_at,created_at,updated_at) VALUES(?,?,?,?,'owner','active','owner',?,?,?,?)"
      ).bind(email, username, hash, salt, now, null, now, now).run();
      const token = await issueSession(result.meta.last_row_id, env);
      return json({ ok: true, message: "Owner account created." }, 201, { "set-cookie": cookie(token) });
    } catch {
      return json({ error: "Email or username is already in use." }, 409);
    }
  }

  if (path === "/api/auth/register" && method === "POST") {
    const email = String(body.email || "").trim().toLowerCase();
    const username = String(body.username || "").trim();
    const password = body.password;
    if (!validEmail(email) || !validUsername(username) || !validPassword(password))
      return json({ error: "Use a valid email, username (3–32 characters), and password (10–128 characters)." }, 400);
    const ownerExists = await env.DB.prepare("SELECT id FROM users WHERE role='owner' LIMIT 1").first();
    if (!ownerExists) return json({ error: "Registration is not available yet." }, 403);
    const registrationSetting = await env.DB.prepare("SELECT value FROM settings WHERE key='registration_enabled'").first();
    if (registrationSetting?.value !== "1") return json({ error: "New account registration is currently closed." }, 403);
    const trialSetting = await env.DB.prepare("SELECT value FROM settings WHERE key='registration_trial_days'").first();
    const trialDays = Math.max(1, Math.min(90, Number(trialSetting?.value || 7)));
    const salt = randomHex(16);
    const hash = await passwordHash(password, salt);
    try {
      const result = await env.DB.prepare(
        "INSERT INTO users(email,username,password_hash,password_salt,role,status,membership_plan,trial_started_at,membership_expires_at,created_at,updated_at) VALUES(?,?,?,?,'user','active','trial',?,?,?,?)"
      ).bind(email, username, hash, salt, now, now + trialDays * 86400, now, now).run();
      const id = result.meta.last_row_id;
      const token = await issueSession(id, env);
      const user = await env.DB.prepare("SELECT id,email,username,role,status,membership_plan,membership_expires_at FROM users WHERE id=?").bind(id).first();
      return json({ ok: true, user: publicUser(user) }, 201, { "set-cookie": cookie(token) });
    } catch (e) {
      return json({ error: "Email or username is already registered." }, 409);
    }
  }

  if (path === "/api/auth/login" && method === "POST") {
    const login = String(body.login || "").trim();
    const password = body.password;
    if (!login || typeof password !== "string") return json({ error: "Enter your username/email and password." }, 400);
    const user = await env.DB.prepare("SELECT * FROM users WHERE email=? COLLATE NOCASE OR username=? COLLATE NOCASE LIMIT 1")
      .bind(login, login).first();
    if (!user || user.status !== "active") return json({ error: "Invalid login details or account unavailable." }, 401);
    const candidate = await passwordHash(password, user.password_salt);
    if (candidate !== user.password_hash) return json({ error: "Invalid login details or account unavailable." }, 401);
    if (user.role !== "owner" && user.membership_expires_at !== null && user.membership_expires_at <= now)
      return json({ error: "Your trial or membership has expired." }, 403);
    await env.DB.prepare("UPDATE users SET last_login_at=?,updated_at=? WHERE id=?").bind(now, now, user.id).run();
    const token = await issueSession(user.id, env);
    return json({ ok: true, user: publicUser(user) }, 200, { "set-cookie": cookie(token) });
  }

  if (path === "/api/auth/logout" && method === "POST") {
    const token = readCookie(request, COOKIE);
    if (token) await env.DB.prepare("DELETE FROM sessions WHERE token_hash=?").bind(await sha256(token)).run();
    return json({ ok: true }, 200, { "set-cookie": cookie("", 0) });
  }

  const user = await currentUser(request, env);
  if (path === "/api/auth/me" && method === "GET") return user ? json({ user: publicUser(user) }) : json({ user: null }, 401);
  if (!user) return json({ error: "Authentication required." }, 401);

  if (path === "/api/signals" && method === "GET") {
    const rows = await env.DB.prepare("SELECT id,symbol,direction,style,timeframe,entry_min,entry_max,stop_loss,take_profit_1,take_profit_2,take_profit_3,confidence,risk_reward,rationale,status,created_at FROM signals ORDER BY created_at DESC LIMIT 100").all();
    return json({ signals: rows.results || [] });
  }
  if (path === "/api/notifications" && method === "GET") {
    const rows = await env.DB.prepare("SELECT id,signal_id,channel,title,body,is_read,created_at FROM notifications WHERE user_id=? ORDER BY created_at DESC LIMIT 100").bind(user.id).all();
    return json({ notifications: rows.results || [] });
  }

  if (user.role !== "owner") return json({ error: "Owner permission required." }, 403);

  if (path === "/api/owner/overview" && method === "GET") {
    const users = await env.DB.prepare("SELECT COUNT(*) AS total, SUM(CASE WHEN status='active' THEN 1 ELSE 0 END) AS active FROM users WHERE role='user'").first();
    const signals = await env.DB.prepare("SELECT COUNT(*) AS total FROM signals").first();
    const settings = await env.DB.prepare("SELECT key,value FROM settings").all();
    return json({ users, signals, settings: settings.results || [], scanner_enabled: false });
  }
  if (path === "/api/owner/settings" && method === "PATCH") {
    const allowed = new Set(["registration_trial_days", "min_confidence", "scan_interval_seconds", "registration_enabled"]);
    const entries = Object.entries(body.settings || {});
    if (!entries.length || entries.some(([k, v]) => !allowed.has(k) ||
      (k === "registration_enabled" ? typeof v !== "boolean" : !/^\\d+$/.test(String(v)))))
      return json({ error: "Invalid settings." }, 400);
    for (const [key, value] of entries) {
      if (key === "registration_enabled") {
        await env.DB.prepare("INSERT INTO settings(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at").bind(key, value ? "1" : "0", now).run();
        continue;
      }
      const n = Number(value);
      if ((key === "registration_trial_days" && (n < 1 || n > 90)) ||
          (key === "min_confidence" && (n < 50 || n > 100)) ||
          (key === "scan_interval_seconds" && (n < 60 || n > 3600))) return json({ error: "Setting is outside the allowed range." }, 400);
      await env.DB.prepare("INSERT INTO settings(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at").bind(key, String(n), now).run();
    }
    return json({ ok: true });
  }
  if (path === "/api/owner/users" && method === "GET") {
    const rows = await env.DB.prepare("SELECT id,email,username,status,membership_plan,trial_started_at,membership_expires_at,created_at,last_login_at FROM users WHERE role='user' ORDER BY created_at DESC LIMIT 500").all();
    return json({ users: rows.results || [] });
  }
  const userMatch = path.match(/^\/api\/owner\/users\/(\d+)$/);
  if (userMatch && method === "PATCH") {
    const targetId = Number(userMatch[1]);
    const target = await env.DB.prepare("SELECT id,role FROM users WHERE id=?").bind(targetId).first();
    if (!target || target.role === "owner") return json({ error: "User not found." }, 404);
    const updates = [];
    const values = [];
    if (["active", "suspended"].includes(body.status)) { updates.push("status=?"); values.push(body.status); }
    if (["trial", "paid", "comp"].includes(body.membership_plan)) { updates.push("membership_plan=?"); values.push(body.membership_plan); }
    if (Number.isInteger(body.extend_days) && body.extend_days >= -3650 && body.extend_days <= 3650) {
      const current = await env.DB.prepare("SELECT membership_expires_at FROM users WHERE id=?").bind(targetId).first();
      const base = Math.max(now, current?.membership_expires_at || now);
      updates.push("membership_expires_at=?"); values.push(base + body.extend_days * 86400);
    }
    if (body.reset_trial === true) {
      const setting = await env.DB.prepare("SELECT value FROM settings WHERE key='registration_trial_days'").first();
      const days = Math.max(1, Math.min(90, Number(setting?.value || 7)));
      updates.push("trial_started_at=?"); values.push(now);
      updates.push("membership_expires_at=?"); values.push(now + days * 86400);
      updates.push("membership_plan=?"); values.push("trial");
    }
    if (!updates.length) return json({ error: "No valid changes supplied." }, 400);
    updates.push("updated_at=?"); values.push(now, targetId);
    await env.DB.prepare("UPDATE users SET " + updates.join(",") + " WHERE id=?").bind(...values).run();
    return json({ ok: true });
  }
  return json({ error: "Not found." }, 404);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      try { return await handleApi(request, env); }
      catch (error) { return json({ error: "Server error. Check Worker logs." }, 500); }
    }
    return env.ASSETS.fetch(request);
  }
};
