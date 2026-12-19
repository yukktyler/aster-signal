import test from "node:test";
import assert from "node:assert/strict";
import { analyzeTradingSetup } from "../src/trading-engine.mjs";
import { trendBias, runHistoricalBacktest } from "../src/mtf-backtest.mjs";

function candles(count, closeAt = i => 100 + i * 0.1) {
  return Array.from({ length: count }, (_, i) => {
    const close = closeAt(i);
    return {
      time: new Date(Date.UTC(2026, 0, 1, 0, i * 15)).toISOString(),
      open: close - 0.03, high: close + 0.1, low: close - 0.1, close, volume: 100
    };
  });
}

test("trading engine fails closed when history is too short", () => {
  const result = analyzeTradingSetup({ candles: candles(59) });
  assert.equal(result.valid, false);
  assert.equal(result.score, 0);
  assert.equal(result.grade, "WAIT");
});

test("trading engine does not publish an ordinary trend as a confirmed setup", () => {
  const result = analyzeTradingSetup({ candles: candles(240) });
  assert.equal(result.valid, false);
  assert.ok(result.score < 70 || result.reason.includes("15m only"));
  assert.ok(Array.isArray(result.diagnostics));
  assert.ok(result.ictSmc);
  assert.ok(result.diagnostics.some(item => item.name.startsWith("ICT/SMC ·")));
});

test("a valid BUY setup exposes five strictly ascending targets at 1R through 5R", () => {
  const history = candles(240, i => 100 + i * 0.1);
  const last = history.length - 1;
  history[last - 1] = { ...history[last - 1], open: 123.7, high: 124, low: 123.5, close: 123.8 };
  history[last] = { ...history[last], open: 123.8, high: 124.8, low: 123.7, close: 124.7 };
  const result = analyzeTradingSetup({ candles: history });
  if (result.valid) {
    assert.ok(result.sl < result.entry);
    assert.ok(result.entry < result.tp1 && result.tp1 < result.tp2 && result.tp2 < result.tp3 && result.tp3 < result.tp4 && result.tp4 < result.tp5);
    assert.deepEqual(result.targetR, [1, 2, 3, 4, 5]);
  } else {
    assert.equal(result.tp4, undefined);
    assert.equal(result.tp5, undefined);
  }
});

test("higher-timeframe trend bias requires enough candles and follows EMA direction", () => {
  assert.equal(trendBias(candles(54)), "UNAVAILABLE");
  assert.equal(trendBias(candles(120)), "BUY");
  assert.equal(trendBias(candles(120, i => 200 - i * 0.1)), "SELL");
});

test("historical backtest is deterministic and reports excluded execution costs", () => {
  const history = candles(240);
  const analyze = ({ candles: prefix }) => prefix.length !== 211 ? { valid: false } : {
    valid: true, direction: "BUY", entry: 100, sl: 99,
    tp1: 101, tp2: 102, tp3: 103, tp4: 104, tp5: 105
  };
  const result = runHistoricalBacktest(history, analyze);
  assert.equal(result.trades, 1);
  assert.equal(result.assumptions.feesAndSlippage, "Not included");
  assert.equal(result.assumptions.data, "Cached 15m candles only");
  assert.ok(Number.isFinite(result.totalR));
});

test("five-target backtest allocates 20 percent at each target and completes at TP5", () => {
  const history = candles(240);
  const analyze = ({ candles: prefix }) => prefix.length !== 211 ? { valid: false } : {
    valid: true, direction: "BUY", entry: 100, sl: 99,
    tp1: 101, tp2: 102, tp3: 103, tp4: 104, tp5: 105
  };
  const result = runHistoricalBacktest(history, analyze);
  assert.equal(result.trades, 1);
  assert.equal(result.recent[0].outcome, "TP5");
  assert.equal(result.recent[0].targetsHit, 5);
  assert.equal(result.totalR, 3);
  assert.match(result.assumptions.partialExits, /TP5/);
});
