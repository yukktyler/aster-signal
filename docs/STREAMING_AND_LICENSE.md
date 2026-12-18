# ASTER SIGNAL — Streaming and Market-Data License Gate

## Current production behavior

ASTER currently uses Twelve Data REST time-series snapshots. The Worker validates OHLC candles, stores snapshots in D1, and the browser checks the latest stored snapshot while the chart is visible. This is **scheduled cached refresh**, not a live tick stream.

The chart currently renders cached 15-minute candles. A 60-second browser check does not request a new provider candle and does not turn the chart into a streaming chart.

## Twelve Data streaming facts

Twelve Data documents the real-time price WebSocket at:

`wss://ws.twelvedata.com/v1/quotes/price?apikey=YOUR_API_KEY`

A client subscribes to symbols and receives price events with a UNIX timestamp and price. The price endpoint does not deliver OHLC candle updates; ASTER would need to aggregate ticks into chart intervals or continue to use REST time-series candles for candle history.

Twelve Data currently documents:
- Full WebSocket access on individual Pro and business Venture plans and above.
- Basic and Grow individual plans are limited to trial symbols (up to 8 simultaneous subscriptions).
- A maximum of three WebSocket connections across the account.
- One WebSocket credit per successfully subscribed symbol.
- WebSocket price events are separate from REST API credits.

Official references:
- https://twelvedata.com/docs/websocket/websocket-getting-started
- https://support.twelvedata.com/en/articles/5194610-websocket-faq
- https://twelvedata.com/pricing

## Commercial-use licensing

Twelve Data's individual plans are licensed for personal or internal use. If ASTER displays market data to customers, members, users of the app, or the public as part of a product/service, confirm and obtain the appropriate business/commercial-use plan (Venture or an applicable custom agreement) directly from Twelve Data before launch.

## Enablement gate

Do not add a browser-visible provider key or expose `MARKET_DATA_API_KEY` in frontend code. A production streaming relay must:
1. Keep the provider key server-side.
2. Authenticate ASTER sessions and enforce membership/rate limits.
3. Use a single coordinated upstream connection rather than one provider connection per browser tab, respecting the provider's account connection cap.
4. Confirm XAU/USD, BTC/USD, and the chosen NAS100/NDX instrument are actually entitled and available on the business account.
5. Handle reconnects, heartbeat, subscription status, stale ticks, market closures, and upstream errors.
6. Aggregate tick events into OHLC bars only when enough valid ticks exist; never fabricate missing candles.
7. Keep historical REST candles and live ticks clearly distinguished in the UI.

## Current status

Streaming is deliberately reported as disabled until the provider business license, WebSocket entitlement, and symbol coverage have been verified. Existing cached REST charts and the scanner remain the fallback. This prevents a false “LIVE” badge and avoids violating the provider's plan or connection limits.
