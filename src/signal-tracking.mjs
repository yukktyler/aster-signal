export function evaluateSignalCandle(signal, candle) {
  const direction = String(signal?.direction || "").toUpperCase();
  if (direction !== "BUY" && direction !== "SELL") {
    throw new TypeError("Signal direction must be BUY or SELL.");
  }
  const high = Number(candle?.high);
  const low = Number(candle?.low);
  const close = Number(candle?.close);
  const stop = Number(signal?.stop_loss);
  if (![high, low, close, stop].every(Number.isFinite) || high < low) {
    throw new TypeError("A valid OHLC candle and stop loss are required.");
  }
  const isBuy = direction === "BUY";
  const stopTouched = isBuy ? low <= stop : high >= stop;
  const targetHits = [1, 2, 3, 4, 5].filter(n => {
    const target = Number(signal["tp" + n]);
    if (!Number.isFinite(target)) return false;
    return isBuy ? high >= target : low <= target;
  });
  return { stopTouched, targetHits, lastPrice: close };
}
