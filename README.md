# ASTER SIGNAL — Complete package

Cloudflare Workers + Static Assets + D1. This release provides the application foundation, secure account APIs, admin bootstrap, signal storage and lifecycle tracking, market-data adapter, rule-based setup screening, optional AI risk review, Telegram alerts, and PWA shell.

## Deploy
1. Configure Cloudflare Worker secrets (never commit them):
   - `MARKET_DATA_API_KEY` — Twelve Data API key.
   - `OPENAI_API_KEY` — optional AI risk review.
   - `OPENAI_MODEL` — optional model override; default `gpt-4o-mini`.
   - `ADMIN_BOOTSTRAP_KEY` — one-time strong secret for first admin creation.
   - `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` — optional Telegram notifications.
2. For an existing ASTER database, apply the additive Package 4–6 migration:
   `npx wrangler d1 execute aster-signal-production-db --remote --file=./migrations/0002_packages_4_5_6.sql`
   For a brand-new database only, initialize with `./schema.sql` instead.
3. Deploy: `npx wrangler deploy`
4. Create the first admin once via POST `/api/admin/bootstrap` with `{key,email,password}`; remove the bootstrap secret after use.
5. Test `/api/health`, register/login, market feed, scan, signal tracking, and Telegram end-to-end.

## Important
- The database migration only creates new `aster_*` tables and indexes; it does not drop, rename, or overwrite legacy tables.
- Scanner runs on the five-minute Cron schedule but throttles scans to roughly 12 minutes. It tracks active signal outcomes each scheduled run.
- The built-in screening logic is a transparent baseline, not a validated profitable strategy. It uses 15m structure/OTE/FVG/liquidity heuristics, EMA/RSI/ATR risk checks, plus 1h and 4h EMA trend alignment before publication. It does not yet cover every requested timeframe (1m/5m/30m/1D), news risk, or institutional order-flow data, and it does not guarantee a daily signal count.
- Each symbol scan now requests 15m, 1h and 4h candle sets. This increases Twelve Data API credit use; confirm the provider plan supports the resulting request rate before enabling frequent scans.
- Market symbols are mapped to Twelve Data identifiers (XAU/USD, BTC/USD, NDX). Provider coverage and plan limits vary; NAS100/NDX may be unavailable on the selected account.
- AI is an optional risk reviewer only; it does not generate price data or guarantee correctness.
- An in-app notification inbox now records new-signal and TP/SL events. Telegram still requires server secrets. iPhone Web Push/VAPID delivery is not implemented or active yet.
- Expired or suspended memberships are denied access to authenticated trading/data APIs; authentication identity and logout remain available so users can recover their accounts. Admin accounts bypass membership expiry.
- Signal publication is committed independently of notification delivery: an inbox or Telegram delivery failure is logged as a delivery issue and does not misreport an already-published signal as a failed scan.
- CI runs deterministic unit tests for MTF trend bias, partial-target backtest R-multiples, conservative stop-first handling, and malformed trade-level rejection.
- The historical backtest endpoint simulates entries using cached 15m candles, 25%/25%/50% partial exits, and a conservative stop-first assumption when stop and target touch in the same candle. Fees/slippage are excluded; this is a research aid, not proof of profitability.
- ABA KHQR/PayWay checkout still requires sandbox credentials and verified server callbacks before activation.
- Run a fresh D1 migration before deploying this release. The Worker references `aster_market_frames` and `aster_notifications`, which are created by migration `0002_packages_4_5_6.sql`.
- Never enable live auto-scanning until the data provider returns valid, fresh candles for all desired symbols and the strategy has been forward-tested.
