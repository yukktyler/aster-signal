import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const html = readFileSync("public/index.html", "utf8");
const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
const duplicates = ids.filter((id, i) => ids.indexOf(id) !== i);
assert.deepEqual([...new Set(duplicates)], [], "HTML IDs must be unique");
assert.doesNotMatch(html, /<section\s+id="dashboard"/i, "Dashboard page must not exist");
assert.doesNotMatch(html, /type=["']email["']|id=["'][^"']*email/i, "No email fields or email UI IDs");
assert.match(html, /id="username"/, "Username login field required");
assert.match(html, /id="password"/, "Password login field required");
assert.match(html, /id="passwordForm"/, "Self-service password change required");
assert.match(html, /data-reset-password/, "Admin password reset UI required");
assert.match(html, /id="drawerNav"/, "Drawer navigation required");
assert.doesNotMatch(html, /<option>NAS100<\/option>/i, "Unverified instruments must not be selectable");
assert.match(html, /Scheduled provider snapshots/, "Market data must be described as scheduled cache, not streaming");
assert.match(readFileSync("public/sw.js", "utf8"), /aster-shell-v[0-9]+/, "PWA shell cache must be versioned for this UI release");
console.log("Menu-only, username/password, password recovery, and unique-ID UI contract passed.");
