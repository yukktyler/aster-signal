# ASTER SIGNAL — Market Data Reliability (Package 12)

## What changed

- Provider candles are validated before they can enter the D1 market cache.
- OHLC values must be positive, finite, and internally consistent.
- Candle timestamps must be strictly increasing; duplicates and out-of-order candles are rejected.
- Latest candle age is checked against the timeframe-specific maximum age.
- Market and candle APIs expose freshness labels (FRESH, DELAYED, STALE, UNKNOWN) based on the latest candle timestamp, not merely the time the Worker fetched the response.
- The chart checks the cached snapshot every 60 seconds while the Charts page is visible and preserves the current zoom when the selected symbol does not change.
- The market table shows the snapshot freshness state.

## Important feed limitation

This is an automatic refresh of the latest **stored provider snapshot**. It is not a streaming price feed, and it does not make Twelve Data update more frequently than the configured provider plan and scheduled scanner. The current chart is based on cached 15-minute OHLC candles. A true tick/streaming chart requires a supported streaming provider and a separate live-feed integration.

The five-minute Worker Cron is still subject to the scanner's own throttling and provider quotas. Do not interpret a 60-second browser refresh as a new market-data fetch.

## Validation

Run:

```bash
node --test tests/*.test.mjs
node --check src/market-quality.mjs
```

The GitHub Actions workflow runs both automatically. The tests cover valid candle acceptance, missing history, duplicate/out-of-order timestamps, malformed/inconsistent OHLC, stale/future candles, and freshness classification.

## Rollout

No D1 migration is required. Deploy the updated Worker and static assets together:

```bash
npx wrangler deploy
```

After deployment, verify `/api/health`, `/api/markets`, and `/api/markets/candles?symbol=XAUUSD`. Confirm the API returns the new version and freshness metadata. If market candles are rejected, inspect the scanner run diagnostics and provider response; do not bypass the validation gate to force a signal.
