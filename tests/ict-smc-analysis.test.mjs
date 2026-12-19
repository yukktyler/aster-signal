import test from "node:test";
import assert from "node:assert/strict";
import { analyzeIctSmcStructure } from "../src/ict-smc-analysis.mjs";

function series(count = 80, closeAt = i => 100 + i * 0.03 + Math.sin(i * 0.55) * 1.8) {
  return Array.from({ length: count }, (_, i) => {
    const close = closeAt(i);
    return {
      time: new Date(Date.UTC(2026, 0, 1, 0, i * 15)).toISOString(),
      open: close - 0.04,
      high: close + 0.12,
      low: close - 0.12,
      close,
      volume: 100
    };
  });
}

test("ICT/SMC analysis fails closed for insufficient candles", () => {
  const result = analyzeIctSmcStructure(series(20));
  assert.equal(result.status, "DATA_UNAVAILABLE");
  assert.equal(result.reason, "INSUFFICIENT_HISTORY");
});

test("ICT/SMC analysis rejects duplicate timestamps and malformed OHLC", () => {
  const duplicate = series();
  duplicate[duplicate.length - 1].time = duplicate[duplicate.length - 2].time;
  assert.equal(analyzeIctSmcStructure(duplicate).status, "DATA_UNAVAILABLE");

  const malformed = series();
  malformed.at(-1).high = malformed.at(-1).low - 1;
  assert.equal(analyzeIctSmcStructure(malformed).reason, "INVALID_OHLC");
});

test("ICT/SMC result is evidence-labelled and never invents market values", () => {
  const result = analyzeIctSmcStructure(series());
  assert.ok(["ANALYZED", "WAIT", "DATA_UNAVAILABLE"].includes(result.status));
  if (result.status !== "DATA_UNAVAILABLE") {
    assert.equal(result.source, "OHLC price-action approximation");
    assert.equal(result.diagnostics.length, 7);
    assert.ok(["BUY", "SELL", "WAIT"].includes(result.direction));
    assert.ok(Number.isFinite(result.dealingRange.high));
    assert.ok(Number.isFinite(result.dealingRange.low));
  }
});

test("ICT/SMC diagnostics use PASS and WAIT rather than assuming missing evidence", () => {
  const result = analyzeIctSmcStructure(series());
  if (result.status !== "DATA_UNAVAILABLE") {
    for (const item of result.diagnostics) assert.ok(["PASS", "WAIT"].includes(item.status));
    assert.ok(["BULLISH", "BEARISH", "NONE"].includes(result.diagnostics.find(x => x.name === "Liquidity sweep").value));
  }
});
