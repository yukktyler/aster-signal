import test from "node:test";
import assert from "node:assert/strict";
import { validateCandles, classifyFreshness } from "../src/market-quality.mjs";

const now = Date.parse("2026-12-18T12:00:00Z");
const candle = (time, open=100, high=105, low=95, close=102) => ({time,open,high,low,close});
const good = [
 candle("2026-12-18 11:30:00"),
 candle("2026-12-18 11:45:00"),
 candle("2026-12-18 12:00:00")
];

test("accepts ordered, fresh OHLC candles", () => {
 const r=validateCandles(good,{nowMs:now,maxAgeMs:60_000,minCount:3});
 assert.equal(r.ok,true);
 assert.equal(r.count,3);
 assert.equal(r.latestCandleAt,"2026-12-18T12:00:00.000Z");
});

test("rejects missing history", () => {
 assert.equal(validateCandles([], {nowMs:now}).reason,"INSUFFICIENT_CANDLES");
});

test("rejects duplicate or out-of-order timestamps", () => {
 assert.equal(validateCandles([good[0],good[0]],{nowMs:now}).reason,"NON_MONOTONIC_TIME");
 assert.equal(validateCandles([good[1],good[0]],{nowMs:now}).reason,"NON_MONOTONIC_TIME");
});

test("rejects malformed and inconsistent OHLC", () => {
 assert.equal(validateCandles([candle("2026-12-18 12:00:00",100,99,95,102)],{nowMs:now,minCount:1}).reason,"INCONSISTENT_OHLC");
 assert.equal(validateCandles([candle("2026-12-18 12:00:00",0,105,95,102)],{nowMs:now,minCount:1}).reason,"INVALID_OHLC");
});

test("rejects stale and future candles", () => {
 assert.equal(validateCandles([candle("2026-12-18 10:00:00")],{nowMs:now,maxAgeMs:60_000,minCount:1}).reason,"STALE_CANDLE");
 assert.equal(validateCandles([candle("2026-12-18 13:00:00")],{nowMs:now,minCount:1}).reason,"FUTURE_CANDLE");
});

test("classifies cached snapshot age transparently", () => {
 assert.equal(classifyFreshness("2026-12-18T11:55:00Z",now),"FRESH");
 assert.equal(classifyFreshness("2026-12-18T11:00:00Z",now),"DELAYED");
 assert.equal(classifyFreshness("2026-12-18T10:00:00Z",now),"STALE");
 assert.equal(classifyFreshness("bad-date",now),"UNKNOWN");
});
