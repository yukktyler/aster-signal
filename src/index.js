const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
});

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      if (url.pathname === "/api/health" && request.method === "GET") {
        let database = "not_configured";
        try {
          if (env.DB) {
            await env.DB.prepare("SELECT 1 AS ok").first();
            database = "connected";
          }
        } catch {
          database = "error";
        }
        return json({
          name: "ASTER SIGNAL",
          status: "online",
          version: "0.1.0-foundation",
          database,
          marketData: "not_configured",
          ai: "not_configured",
          scanner: "disabled_until_verified",
          timestamp: new Date().toISOString()
        });
      }
      if (url.pathname === "/api/markets" && request.method === "GET") {
        return json({
          status: "provider_not_configured",
          message: "Live market data is unavailable until a supported provider is configured.",
          symbols: ["XAUUSD", "BTCUSD", "NAS100"],
          markets: []
        }, 503);
      }
      if (url.pathname === "/api/signals" && request.method === "GET") {
        if (!env.DB) return json({ signals: [], status: "database_not_configured" }, 503);
        try {
          const result = await env.DB.prepare(
            "SELECT id, symbol, direction, timeframe, entry_price, stop_loss, tp1, tp2, tp3, status, grade, confidence, rationale, created_at, expires_at FROM trading_signals ORDER BY created_at DESC LIMIT 50"
          ).all();
          return json({ signals: result.results || [] });
        } catch {
          return json({ signals: [], status: "schema_not_applied" }, 503);
        }
      }
      return json({ error: "API route not implemented yet." }, 404);
    }
    return env.ASSETS.fetch(request);
  },

  async scheduled(event, env, ctx) {
    // Scanner intentionally remains disabled until live data and AI adapters
    // are configured and validated. Cron is only a scheduling foundation.
    console.log("ASTER SIGNAL scheduled event received; scanner remains disabled pending provider verification.");
  }
};
