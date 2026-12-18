# ASTER SIGNAL — Complete package

Cloudflare Workers + Static Assets + D1. This release provides the application foundation, secure account APIs, admin bootstrap, signal storage and lifecycle tracking, market-data adapter, rule-based setup screening, optional AI risk review, Telegram alerts, and PWA shell.

## Deploy
1. Configure Cloudflare Worker secrets (never commit them):
   - `MARKET_DATA_API_KEY` — Twelve Data API key.
   - `OPENAI_API_KEY` — optional AI risk review.
   - `OPENAI_MODEL` — optional model override; default `gpt-4o-mini`.
   - `ADMIN_BOOTSTRAP_KEY` — one-time strong secret for first admin creation.
   - `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` — optional Telegram notifications.
2. Run the additive migration after reviewing it:
   `npx wrangler d1 execute aster-signal-production-db --remote --file=./schema.sql`
3. Deploy: `npx wrangler deploy`
4. Create the first admin once via POST `/api/admin/bootstrap` with `{key,email,password}`; remove the bootstrap secret after use.
5. Test `/api/health`, register/login, market feed, scan, signal tracking, and Telegram end-to-end.

## Important
- The database migration only creates new `aster_*` tables and indexes; it does not drop, rename, or overwrite legacy tables.
- Scanner runs on the five-minute Cron schedule but throttles scans to roughly 12 minutes. It tracks active signal outcomes each scheduled run.
- The built-in screening logic is a transparent baseline, not a validated profitable strategy. It uses 15m EMA/RSI, recent structure, sweep/FVG heuristics and ATR-based risk. It does **not** yet claim full multi-timeframe ICT/SMC validation or a guaranteed daily signal count.
- Market symbols are mapped to Twelve Data identifiers (XAU/USD, BTC/USD, NDX). Provider coverage and plan limits vary; NAS100/NDX may be unavailable on the selected account.
- AI is an optional risk reviewer only; it does not generate price data or guarantee correctness.
- Push/VAPID and ABA KHQR/PayWay sandbox checkout require provider-specific credentials and end-to-end integration before activation. They are not advertised as active in this release.
- Backtest, multi-timeframe engine, advanced chart overlays and verified payment callbacks remain future hardening work. Do not represent this foundation as production-ready without tests and provider validation.
- Never enable live auto-scanning until the data provider returns valid, fresh candles for all desired symbols and the strategy has been forward-tested.
