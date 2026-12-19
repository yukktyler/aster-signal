import test from "node:test";
import assert from "node:assert/strict";
import { ENABLED_SYMBOLS, INSTRUMENTS, PROVIDER_SYMBOLS, getInstrument, publicInstrumentCatalog } from "../src/instrument-registry.mjs";

test("instrument registry classifies Gold, Crypto, Index and Forex", () => {
  assert.equal(getInstrument("XAUUSD").assetClass, "GOLD");
  assert.equal(getInstrument("BTCUSD").assetClass, "CRYPTO");
  assert.equal(getInstrument("NAS100").assetClass, "INDEX");
  assert.equal(getInstrument("NAS100").enabled, false);
  assert.equal(getInstrument("EURUSD").assetClass, "FOREX");
});

test("unverified Forex provider entitlements are explicitly disabled", () => {
  for (const symbol of ["EURUSD", "GBPUSD", "USDJPY", "NAS100"]) {
    const instrument = getInstrument(symbol);
    assert.equal(instrument.enabled, false);
    assert.ok(["NOT_ENABLED_PROVIDER_ENTITLEMENT_UNVERIFIED", "NOT_ENABLED_PROVIDER_PLAN_UNVERIFIED"].includes(instrument.availability));
    assert.equal(PROVIDER_SYMBOLS[symbol], undefined);
    assert.equal(ENABLED_SYMBOLS.includes(symbol), false);
  }
});

test("public catalog omits provider credentials and preserves enabled instrument list", () => {
  const catalog = publicInstrumentCatalog();
  assert.equal(catalog.length, INSTRUMENTS.length);
  assert.deepEqual(catalog.filter(x => x.enabled).map(x => x.symbol), ENABLED_SYMBOLS);
  assert.ok(catalog.every(x => !("providerSymbol" in x) && !("apiKey" in x)));
});
