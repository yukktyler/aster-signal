const finite = Number.isFinite;

export function validateCandles(candles, {
  nowMs = Date.now(),
  intervalMs = 15 * 60 * 1000,
  maxAgeMs = 50 * 60 * 1000,
  futureToleranceMs = 5 * 60 * 1000,
  minCount = 2
} = {}) {
  if (!Array.isArray(candles) || candles.length < minCount) {
    return { ok: false, reason: "INSUFFICIENT_CANDLES", count: Array.isArray(candles) ? candles.length : 0 };
  }

  let previousTime = -Infinity;
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const time = typeof c?.time === "number"
      ? c.time
      : Date.parse(String(c?.time || "").replace(" ", "T") + "Z");
    if (!finite(time)) return { ok: false, reason: "INVALID_TIMESTAMP", index: i };
    if (time <= previousTime) return { ok: false, reason: "NON_MONOTONIC_TIME", index: i };
    previousTime = time;

    if (![c.open, c.high, c.low, c.close].every(v => finite(v) && v > 0)) {
      return { ok: false, reason: "INVALID_OHLC", index: i };
    }
    if (c.high < Math.max(c.open, c.close) ||
        c.low > Math.min(c.open, c.close) ||
        c.high < c.low) {
      return { ok: false, reason: "INCONSISTENT_OHLC", index: i };
    }
  }

  const latest = candles[candles.length - 1];
  const latestTime = typeof latest.time === "number"
    ? latest.time
    : Date.parse(String(latest.time).replace(" ", "T") + "Z");
  const ageMs = nowMs - latestTime;
  if (ageMs < -futureToleranceMs) return { ok: false, reason: "FUTURE_CANDLE", ageMs };
  if (ageMs > maxAgeMs) return { ok: false, reason: "STALE_CANDLE", ageMs };

  return {
    ok: true,
    count: candles.length,
    latestCandleAt: new Date(latestTime).toISOString(),
    ageMs: Math.max(0, ageMs),
    intervalMs
  };
}

export function classifyFreshness(fetchedAt, nowMs = Date.now()) {
  const timestamp = Date.parse(fetchedAt || "");
  if (!finite(timestamp)) return "UNKNOWN";
  const age = nowMs - timestamp;
  if (age < -60_000) return "UNKNOWN";
  if (age <= 15 * 60_000) return "FRESH";
  if (age <= 60 * 60_000) return "DELAYED";
  return "STALE";
}
