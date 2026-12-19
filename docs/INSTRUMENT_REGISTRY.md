# Instrument registry and provider gates

The registry separates instrument identity from provider symbols and exposes asset class / availability metadata.

Enabled candidates currently mirror the configured market scan set: XAUUSD (Gold), BTCUSD (Crypto), and NAS100 (Index; provider plan dependent). EURUSD, GBPUSD, and USDJPY are registered as Forex instruments but deliberately disabled until the configured Twelve Data account's entitlement and quota are verified.

The public catalog never exposes provider symbols or API credentials. A disabled instrument must not be queried by the scanner and must not be displayed as live. Enabling an instrument requires provider entitlement verification, quota budgeting, timeframe support checks, and a successful fresh-candle validation.

This registry does not imply that any disabled pair is currently available on the user's plan.
