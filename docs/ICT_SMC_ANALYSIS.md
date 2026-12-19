# ICT/SMC diagnostics package

This module provides deterministic, explainable price-action diagnostics from validated OHLC candles:

- Confirmed swing highs/lows and HH/HL or LH/LL structure.
- BOS and CHOCH transition checks.
- Wick-through / close-back liquidity sweep checks.
- Three-candle Fair Value Gap zones and subsequent mitigation state.
- Nearby opposing-candle order-block approximation.
- Dealing-range equilibrium and premium/discount location.
- 62%–79% OTE retracement zones.
- PASS / WAIT / DATA_UNAVAILABLE diagnostics.

## Important limitations

This is an OHLC-based price-action approximation. It is not institutional order-flow, broker depth, exchange liquidity, or verified order-block data. The output must be shown with its source label and must not be presented as a certainty. Missing, malformed, or non-monotonic candles fail closed with DATA_UNAVAILABLE.

The module does not generate entry prices, stops, targets, market quotes, or signals. It is an analysis component; publication still requires the server's deterministic trade eligibility, data freshness, multi-timeframe, and risk gates.

## Validation

`node --check src/ict-smc-analysis.mjs`
`node --test tests/ict-smc-analysis.test.mjs`
