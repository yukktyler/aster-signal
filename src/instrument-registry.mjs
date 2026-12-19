const rows = [
  { symbol: "XAUUSD", name: "Gold / US Dollar", assetClass: "GOLD", provider: "Twelve Data", providerSymbol: "XAU/USD", enabled: true, availability: "CONFIGURED_SYMBOL" },
  { symbol: "BTCUSD", name: "Bitcoin / US Dollar", assetClass: "CRYPTO", provider: "Twelve Data", providerSymbol: "BTC/USD", enabled: true, availability: "CONFIGURED_SYMBOL" },
  { symbol: "NAS100", name: "Nasdaq 100", assetClass: "INDEX", provider: "Twelve Data", providerSymbol: "NDX", enabled: false, availability: "NOT_ENABLED_PROVIDER_PLAN_UNVERIFIED" },
  { symbol: "EURUSD", name: "Euro / US Dollar", assetClass: "FOREX", provider: "Twelve Data", providerSymbol: "EUR/USD", enabled: false, availability: "NOT_ENABLED_PROVIDER_ENTITLEMENT_UNVERIFIED" },
  { symbol: "GBPUSD", name: "British Pound / US Dollar", assetClass: "FOREX", provider: "Twelve Data", providerSymbol: "GBP/USD", enabled: false, availability: "NOT_ENABLED_PROVIDER_ENTITLEMENT_UNVERIFIED" },
  { symbol: "USDJPY", name: "US Dollar / Japanese Yen", assetClass: "FOREX", provider: "Twelve Data", providerSymbol: "USD/JPY", enabled: false, availability: "NOT_ENABLED_PROVIDER_ENTITLEMENT_UNVERIFIED" }
];

export const INSTRUMENTS = Object.freeze(rows.map(row => Object.freeze(row)));
export const ENABLED_SYMBOLS = Object.freeze(INSTRUMENTS.filter(row => row.enabled).map(row => row.symbol));
export const PROVIDER_SYMBOLS = Object.freeze(Object.fromEntries(
  INSTRUMENTS.filter(row => row.enabled).map(row => [row.symbol, row.providerSymbol])
));

export function getInstrument(symbol) {
  return INSTRUMENTS.find(row => row.symbol === String(symbol || "").toUpperCase()) || null;
}

export function publicInstrumentCatalog() {
  return INSTRUMENTS.map(({ symbol, name, assetClass, enabled, availability }) => ({
    symbol, name, assetClass, enabled, availability
  }));
}
