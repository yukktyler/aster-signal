const finite = Number.isFinite;

const unavailable = reason => ({
  status: "DATA_UNAVAILABLE",
  reason,
  diagnostics: [
    { name: "Swing structure", status: "DATA_UNAVAILABLE" },
    { name: "BOS / CHOCH", status: "DATA_UNAVAILABLE" },
    { name: "Liquidity sweep", status: "DATA_UNAVAILABLE" },
    { name: "Fair Value Gap", status: "DATA_UNAVAILABLE" },
    { name: "Order block", status: "DATA_UNAVAILABLE" },
    { name: "Premium / Discount", status: "DATA_UNAVAILABLE" },
    { name: "OTE", status: "DATA_UNAVAILABLE" }
  ]
});

function findPivots(candles, left = 2, right = 2) {
  const highs = [], lows = [];
  for (let i = left; i < candles.length - right; i++) {
    const current = candles[i];
    const before = candles.slice(i - left, i);
    const after = candles.slice(i + 1, i + right + 1);
    if (before.every(c => current.high > c.high) && after.every(c => current.high >= c.high)) {
      highs.push({ price: current.high, index: i, time: current.time });
    }
    if (before.every(c => current.low < c.low) && after.every(c => current.low <= c.low)) {
      lows.push({ price: current.low, index: i, time: current.time });
    }
  }
  return { highs, lows };
}

function latestFvg(candles, direction, lookback = 40) {
  const start = Math.max(2, candles.length - lookback);
  for (let i = candles.length - 1; i >= start; i--) {
    const first = candles[i - 2], third = candles[i];
    if (direction === "BULLISH" && third.low > first.high) {
      const lower = first.high, upper = third.low;
      const touched = candles.slice(i + 1).some(c => c.low <= upper && c.high >= lower);
      return { direction, lower, upper, formedAt: third.time, index: i, mitigated: touched };
    }
    if (direction === "BEARISH" && third.high < first.low) {
      const lower = third.high, upper = first.low;
      const touched = candles.slice(i + 1).some(c => c.high >= lower && c.low <= upper);
      return { direction, lower, upper, formedAt: third.time, index: i, mitigated: touched };
    }
  }
  return null;
}

function latestOrderBlock(candles, direction, swingIndex, currentIndex) {
  const start = Math.max(0, currentIndex - 12, swingIndex ?? currentIndex - 12);
  for (let i = currentIndex - 1; i >= start; i--) {
    const c = candles[i];
    if (direction === "BULLISH" && c.close < c.open) {
      return { direction, lower: c.low, upper: c.high, formedAt: c.time, index: i };
    }
    if (direction === "BEARISH" && c.close > c.open) {
      return { direction, lower: c.low, upper: c.high, formedAt: c.time, index: i };
    }
  }
  return null;
}

/**
 * Deterministic ICT/SMC-style diagnostics from verified OHLC candles.
 * This is a transparent price-action approximation, not exchange order-flow data.
 * It never synthesizes prices; missing/invalid history returns DATA_UNAVAILABLE.
 */
export function analyzeIctSmcStructure(candles, { lookback = 60, pivotStrength = 2 } = {}) {
  if (!Array.isArray(candles) || candles.length < Math.max(20, lookback)) {
    return unavailable("INSUFFICIENT_HISTORY");
  }

  let previousTime = -Infinity;
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const time = typeof c?.time === "number" ? c.time : Date.parse(String(c?.time || ""));
    if (!finite(time) || time <= previousTime) return unavailable("INVALID_OR_NON_MONOTONIC_CANDLES");
    previousTime = time;
    if (![c.open, c.high, c.low, c.close].every(v => finite(v) && v > 0) ||
        c.high < Math.max(c.open, c.close) ||
        c.low > Math.min(c.open, c.close) ||
        c.high < c.low) return unavailable("INVALID_OHLC");
  }

  const data = candles.slice(-lookback);
  const current = data.at(-1), previous = data.at(-2);
  const pivots = findPivots(data, pivotStrength, pivotStrength);
  const lastHigh = pivots.highs.at(-1), priorHigh = pivots.highs.at(-2);
  const lastLow = pivots.lows.at(-1), priorLow = pivots.lows.at(-2);
  if (!lastHigh || !lastLow) return unavailable("SWING_POINTS_NOT_CONFIRMED");

  const higherHighs = Boolean(priorHigh && lastHigh.price > priorHigh.price);
  const higherLows = Boolean(priorLow && lastLow.price > priorLow.price);
  const lowerHighs = Boolean(priorHigh && lastHigh.price < priorHigh.price);
  const lowerLows = Boolean(priorLow && lastLow.price < priorLow.price);
  const swingTrend = higherHighs && higherLows ? "BULLISH" :
    lowerHighs && lowerLows ? "BEARISH" : "RANGING";

  const bullishBos = current.close > lastHigh.price && previous.close <= lastHigh.price;
  const bearishBos = current.close < lastLow.price && previous.close >= lastLow.price;
  const bullishChoch = swingTrend === "BEARISH" && bullishBos;
  const bearishChoch = swingTrend === "BULLISH" && bearishBos;
  const bos = bullishBos ? "BULLISH" : bearishBos ? "BEARISH" : "NONE";
  const choch = bullishChoch ? "BULLISH" : bearishChoch ? "BEARISH" : "NONE";

  const recent = data.slice(-8, -1);
  const bullishSweep = recent.some(c => c.low < lastLow.price) === false &&
    current.low < lastLow.price && current.close > lastLow.price;
  const bearishSweep = recent.some(c => c.high > lastHigh.price) === false &&
    current.high > lastHigh.price && current.close < lastHigh.price;

  const bullishFvg = latestFvg(data, "BULLISH");
  const bearishFvg = latestFvg(data, "BEARISH");
  const bullishOb = bullishBos ? latestOrderBlock(data, "BULLISH", lastHigh.index, data.length - 1) : null;
  const bearishOb = bearishBos ? latestOrderBlock(data, "BEARISH", lastLow.index, data.length - 1) : null;

  const rangeHigh = Math.max(lastHigh.price, lastLow.price);
  const rangeLow = Math.min(lastHigh.price, lastLow.price);
  const equilibrium = (rangeHigh + rangeLow) / 2;
  const premiumDiscount = current.close > equilibrium ? "PREMIUM" :
    current.close < equilibrium ? "DISCOUNT" : "EQUILIBRIUM";

  const bullishOte = {
    lower: rangeHigh - (rangeHigh - rangeLow) * 0.79,
    upper: rangeHigh - (rangeHigh - rangeLow) * 0.62
  };
  const bearishOte = {
    lower: rangeLow + (rangeHigh - rangeLow) * 0.62,
    upper: rangeLow + (rangeHigh - rangeLow) * 0.79
  };
  const inBullishOte = current.close >= bullishOte.lower && current.close <= bullishOte.upper;
  const inBearishOte = current.close >= bearishOte.lower && current.close <= bearishOte.upper;

  const diagnostics = [
    { name: "Swing structure", status: swingTrend === "RANGING" ? "WAIT" : "PASS", value: swingTrend },
    { name: "BOS / CHOCH", status: bos !== "NONE" || choch !== "NONE" ? "PASS" : "WAIT", value: { bos, choch } },
    { name: "Liquidity sweep", status: bullishSweep || bearishSweep ? "PASS" : "WAIT", value: bullishSweep ? "BULLISH" : bearishSweep ? "BEARISH" : "NONE" },
    { name: "Fair Value Gap", status: bullishFvg || bearishFvg ? "PASS" : "WAIT", value: bullishFvg || bearishFvg || null },
    { name: "Order block", status: bullishOb || bearishOb ? "PASS" : "WAIT", value: bullishOb || bearishOb || null },
    { name: "Premium / Discount", status: "PASS", value: premiumDiscount },
    { name: "OTE", status: inBullishOte || inBearishOte ? "PASS" : "WAIT", value: { bullish: bullishOte, bearish: bearishOte, inBullishOte, inBearishOte } }
  ];

  const evidenceCount = diagnostics.filter(d => d.status === "PASS").length;
  const direction = bullishSweep || bullishChoch || (bos === "BULLISH" && inBullishOte) ? "BUY" :
    bearishSweep || bearishChoch || (bos === "BEARISH" && inBearishOte) ? "SELL" : "WAIT";

  return {
    status: direction === "WAIT" ? "WAIT" : "ANALYZED",
    direction,
    swingTrend,
    bos,
    choch,
    liquiditySweep: bullishSweep ? "BULLISH" : bearishSweep ? "BEARISH" : "NONE",
    fairValueGaps: { bullish: bullishFvg, bearish: bearishFvg },
    orderBlocks: { bullish: bullishOb, bearish: bearishOb },
    dealingRange: { high: rangeHigh, low: rangeLow, equilibrium, location: premiumDiscount },
    ote: { bullish: bullishOte, bearish: bearishOte, inBullishOte, inBearishOte },
    evidenceCount,
    diagnostics,
    source: "OHLC price-action approximation",
    latestCandleAt: typeof current.time === "number" ? new Date(current.time).toISOString() : current.time
  };
}
