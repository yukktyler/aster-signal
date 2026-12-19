# Instrument registry and provider gates

The registry separates instrument identity from provider symbols and exposes asset class / availability metadata.

Only XAUUSD (Gold) and BTCUSD (Crypto) are enabled for scanning. NAS100 (Index) is registered but disabled because NDX access is plan-dependent. EURUSD, GBPUSD, and USDJPY are registered as Forex instruments but deliberately disabled until the configured Twelve Data account's entitlement and quota are verified.

The public catalog never exposes provider symbols or API credentials. A disabled instrument must not be queried by the scanner and must not be displayed as live. Enabling an instrument requires provider entitlement verification, quota budgeting, timeframe support checks, and a successful fresh-candle validation.

This registry does not imply that any disabled pair is currently available on the user's plan.
