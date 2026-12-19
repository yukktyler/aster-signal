import { analyzeIctSmcStructure } from "./ict-smc-analysis.mjs";

const avg = a => a.reduce((x, y) => x + y, 0) / a.length;
const ok = Number.isFinite;

function ema(values, period) {
  if (values.length < period) return null;
  let value = avg(values.slice(0, period));
  const k = 2 / (period + 1);
  for (let i = period; i < values.length; i++) value = values[i] * k + value * (1 - k);
  return value;
}

function rsi(values, period = 14) {
  if (values.length <= period) return null;
  let gains = 0, losses = 0;
  for (let i = values.length - period; i < values.length; i++) {
    const delta = values[i] - values[i - 1];
    if (delta > 0) gains += delta;
    else losses -= delta;
  }
  return losses === 0 ? 100 : 100 - 100 / (1 + (gains / period) / (losses / period));
}

function atr(candles, period = 14) {
  if (candles.length <= period) return null;
  return avg(candles.slice(-period).map((c, j) => {
    const previous = candles[candles.length - period + j - 1];
    return Math.max(c.high - c.low, Math.abs(c.high - previous.close), Math.abs(c.low - previous.close));
  }));
}

function pivots(candles) {
  const highs = [], lows = [];
  for (let i = 2; i < candles.length - 2; i++) {
    const current = candles[i], before = candles.slice(i - 2, i), after = candles.slice(i + 1, i + 3);
    if (before.every(x => current.high > x.high) && after.every(x => current.high >= x.high)) highs.push(current.high);
    if (before.every(x => current.low < x.low) && after.every(x => current.low <= x.low)) lows.push(current.low);
  }
  return { high: highs.at(-1), low: lows.at(-1) };
}

export function analyzeTradingSetup(snapshot) {
  const candles = snapshot?.candles || [];
  const closes = candles.map(c => c.close);
  if (candles.length < 200 || candles.some(c => ![c.open, c.high, c.low, c.close].every(ok))) {
    return { valid: false, grade: "WAIT", score: 0, reason: "At least 200 valid candles are required.", timeframe: "15m", diagnostics: [] };
  }

  const current = candles.at(-1), previous = candles.at(-2);
  const ictSmc = analyzeIctSmcStructure(candles, { lookback: 60 });
  const e20 = ema(closes, 20), e50 = ema(closes, 50), e200 = ema(closes, 200);
  const momentum = rsi(closes), volatility = atr(candles);
  const range = candles.slice(-21, -1);
  const rangeHigh = Math.max(...range.map(c => c.high));
  const rangeLow = Math.min(...range.map(c => c.low));
  const swing = pivots(candles.slice(-45));
  const swingHigh = swing.high || rangeHigh, swingLow = swing.low || rangeLow;
  const midpoint = (rangeHigh + rangeLow) / 2;
  const bullSweep = current.low < swingLow && current.close > swingLow;
  const bearSweep = current.high > swingHigh && current.close < swingHigh;
  const bullBos = current.close > swingHigh, bearBos = current.close < swingLow;
  const bullFvg = current.low > candles.at(-3).high, bearFvg = current.high < candles.at(-3).low;
  const location = current.close > midpoint ? "PREMIUM" : current.close < midpoint ? "DISCOUNT" : "EQUILIBRIUM";
  const span = rangeHigh - rangeLow;
  const oteBuy = span > 0 && current.close >= rangeLow + span * .62 && current.close <= rangeLow + span * .79;
  const oteSell = span > 0 && current.close <= rangeHigh - span * .62 && current.close >= rangeHigh - span * .79;
  const trend = e20 > e50 && e50 > e200 ? "BUY" : e20 < e50 && e50 < e200 ? "SELL" : "MIXED";

  const candidates = ["BUY", "SELL"].map(side => {
    const buy = side === "BUY";
    const checks = [
      ["Trend alignment", trend === side, 15],
      ["Structure break (BOS)", buy ? bullBos : bearBos, 15],
      ["Liquidity sweep", buy ? bullSweep : bearSweep, 15],
      ["Fair Value Gap", buy ? bullFvg : bearFvg, 10],
      ["OTE pullback", buy ? oteBuy : oteSell, 10],
      ["Order-block context", candles.slice(-8, -1).some(c => buy ? c.close < c.open : c.close > c.open), 5],
      ["Candle confirmation", buy ? current.close > current.open && current.close > previous.high : current.close < current.open && current.close < previous.low, 10],
      ["RSI momentum", buy ? momentum >= 45 && momentum <= 70 : momentum >= 30 && momentum <= 55, 5]
    ];
    return { side, checks, score: checks.reduce((sum, check) => sum + (check[1] ? check[2] : 0), 0) };
  });

  candidates.sort((a, b) => b.score - a.score);
  const best = candidates[0], buy = best.side === "BUY";
  const diagnostics = [
    ...best.checks.map(([name, passed]) => ({ name, status: passed ? "PASS" : "WAIT" })),
    ...ictSmc.diagnostics.map(item => ({ ...item, name: "ICT/SMC · " + item.name }))
  ];
  const confirmed = best.checks.filter(x => x[1]).map(x => x[0]).join(", ");
  const missing = best.checks.filter(x => !x[1]).map(x => x[0]).join(", ");
  const indicators = {
    ema20: e20, ema50: e50, ema200: e200, rsi: momentum, atr: volatility,
    swingHigh, swingLow, location, trend, bullSweep, bearSweep, bullFvg, bearFvg,
    bullBos, bearBos, oteBuy, oteSell,
    ictSmcStatus: ictSmc.status, ictSmcDirection: ictSmc.direction || "WAIT"
  };

  if (best.score < 70 || !best.checks[1][1] || !best.checks[6][1] || !volatility) {
    return {
      valid: false, direction: best.side, score: best.score,
      grade: best.score >= 55 ? "WAIT" : "REJECT",
      reason: "15m only. Confirmed: " + (confirmed || "none") + ". Missing: " + (missing || "valid volatility") + ".",
      timeframe: "15m", diagnostics, indicators, ictSmc
    };
  }

  const entry = current.close;
  const structuralStop = buy ? Math.min(swingLow, current.low) - volatility * .15 : Math.max(swingHigh, current.high) + volatility * .15;
  const volatilityStop = buy ? entry - volatility * 1.1 : entry + volatility * 1.1;
  const stopLoss = buy ? Math.min(structuralStop, volatilityStop) : Math.max(structuralStop, volatilityStop);
  const risk = Math.abs(entry - stopLoss);
  if (!ok(risk) || risk <= 0 || risk / entry > .025) {
    return { valid: false, direction: best.side, score: best.score, grade: "REJECT", reason: "Invalid stop distance or risk exceeds 2.5% of entry.", timeframe: "15m", diagnostics, indicators, ictSmc };
  }

  const targets = [1, 2, 3, 4, 5].map(multiple => buy ? entry + multiple * risk : entry - multiple * risk);
  return {
    valid: true, direction: best.side, score: best.score,
    grade: best.score >= 85 ? "A+" : best.score >= 78 ? "A" : "B",
    entry, sl: stopLoss,
    tp1: targets[0], tp2: targets[1], tp3: targets[2], tp4: targets[3], tp5: targets[4],
    targetR: [1, 2, 3, 4, 5], riskReward: 5,
    reason: "15m only · " + trend + " · " + location + " · confirmed: " + confirmed + ".",
    timeframe: "15m", diagnostics, indicators, ictSmc
  };
}
