import test from "node:test";
import assert from "node:assert/strict";
import { trendBias, runHistoricalBacktest } from "../src/mtf-backtest.mjs";

const candle = (close, high=close, low=close, time="2026-01-01 00:00:00") => ({
  time, open: close, high, low, close, volume: 1
});
const setup = () => ({
  valid: true, direction: "BUY", entry: 100, sl: 99,
  tp1: 101, tp2: 102, tp3: 103, tp4: 104, tp5: 105
});
const analyzer = () => setup();

test("trendBias identifies rising and flat markets", () => {
  const rising = Array.from({length: 60}, (_, i) => candle(100 + i));
  const flat = Array.from({length: 60}, () => candle(100));
  assert.equal(trendBias(rising), "BUY");
  assert.equal(trendBias(flat), "NEUTRAL");
  assert.equal(trendBias(rising.slice(0, 40)), "UNAVAILABLE");
});

test("backtest records 3R for all five partial targets", () => {
  const rows = Array.from({length: 213}, (_, i) => candle(100, i === 211 ? 106 : 100, 100, `2026-01-01 00:${String(i).padStart(2,"0")}:00`));
  const result = runHistoricalBacktest(rows, analyzer);
  assert.equal(result.trades, 1);
  assert.equal(result.recent[0].outcome, "TP5");
  assert.equal(result.recent[0].resultR, 3);
});

test("backtest conservatively prioritizes stop when stop and targets touch together", () => {
  const rows = Array.from({length: 213}, (_, i) => candle(100, i === 211 ? 104 : 100, i === 211 ? 98 : 100));
  const result = runHistoricalBacktest(rows, analyzer);
  assert.equal(result.trades, 1);
  assert.equal(result.recent[0].outcome, "STOP_LOSS");
  assert.equal(result.recent[0].resultR, -1);
});

test("backtest ignores malformed or directionally invalid trade levels", () => {
  const rows = Array.from({length: 213}, () => candle(100));
  const result = runHistoricalBacktest(rows, () => ({...setup(), tp2: 99.5}));
  assert.equal(result.trades, 0);
});
