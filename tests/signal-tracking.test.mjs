import test from "node:test";
import assert from "node:assert/strict";
import { evaluateSignalCandle } from "../src/signal-tracking.mjs";

const buy = { direction: "BUY", stop_loss: 99, tp1: 101, tp2: 102, tp3: 103, tp4: 104, tp5: 105 };
const sell = { direction: "SELL", stop_loss: 101, tp1: 99, tp2: 98, tp3: 97, tp4: 96, tp5: 95 };

test("BUY detects a target touched by the candle wick even if close retreats", () => {
  const result = evaluateSignalCandle(buy, { high: 102.5, low: 100, close: 100.4 });
  assert.equal(result.stopTouched, false);
  assert.deepEqual(result.targetHits, [1, 2]);
  assert.equal(result.lastPrice, 100.4);
});

test("SELL detects target touches from the candle low", () => {
  const result = evaluateSignalCandle(sell, { high: 100.5, low: 97.5, close: 99.8 });
  assert.equal(result.stopTouched, false);
  assert.deepEqual(result.targetHits, [1, 2]);
});

test("same candle can report stop and target; caller must conservatively prioritize stop", () => {
  const result = evaluateSignalCandle(buy, { high: 102, low: 98, close: 100 });
  assert.equal(result.stopTouched, true);
  assert.deepEqual(result.targetHits, [1, 2]);
});

test("invalid candles and signal directions fail closed", () => {
  assert.throws(() => evaluateSignalCandle(buy, { high: 98, low: 99, close: 100 }), /valid OHLC/);
  assert.throws(() => evaluateSignalCandle({ ...buy, direction: "LONG" }, { high: 101, low: 99, close: 100 }), /direction/);
});
