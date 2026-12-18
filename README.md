# ASTER SIGNAL — Complete package

Cloudflare Workers + Static Assets + D1. This release provides the application foundation, secure account APIs, admin bootstrap, signal storage and lifecycle tracking, market-data adapter, rule-based setup screening, optional AI risk review, Telegram alerts, and PWA shell.

## Deploy
1. Configure Cloudflare Worker secrets (never commit them):
   - `MARKET_DATA_API_KEY` — Twelve Data API key.
   - `OPENAI_API_KEY` — optional AI risk review.
   - `OPENAI_MODEL` — optional model override; default `gpt-4o-mini`.
   - `ADMIN_BOOTSTRAP_KEY` — one-time strong secret for first admin creation.
   - `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` — optional Telegram notifications.
   - `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and `VAPID_SUBJECT` — Web Push (generate a matching P-256 VAPID key pair; public key is uncompressed 65-byte base64url, private key is 32-byte base64url scalar; subject should be a mailto: address or HTTPS URL).
   - `RATE_LIMIT_SECRET` — recommended strong random secret used to HMAC-hash client IP identifiers for rate-limit records.
2. For an existing ASTER database, apply the additive Package 4–6 migration:
   `npx wrangler d1 execute aster-signal-production-db --remote --file=./migrations/0002_packages_4_5_6.sql`
   Then apply Web Push subscriptions: `npx wrangler d1 execute aster-signal-production-db --remote --file=./migrations/0003_web_push.sql`
   Then apply delivery monitor tables: `npx wrangler d1 execute aster-signal-production-db --remote --file=./migrations/0004_delivery_monitor.sql`
   Then apply API rate-limit tables: `npx wrangler d1 execute aster-signal-production-db --remote --file=./migrations/0005_security_rate_limits.sql`
   For a brand-new database only, initialize with `./schema.sql` instead.
3. Deploy: `npx wrangler deploy`
4. Create the first admin once via POST `/api/admin/bootstrap` with `{key,email,password}`; remove the bootstrap secret after use.
5. Test `/api/health`, register/login, market feed, scan, signal tracking, and Telegram end-to-end.

## Important
- The database migration only creates new `aster_*` tables and indexes; it does not drop, rename, or overwrite legacy tables.
- Scanner runs on the five-minute Cron schedule but throttles scans to roughly 12 minutes. It tracks active signal outcomes each scheduled run.
- The built-in screening logic is a transparent baseline, not a validated profitable strategy. It uses 15m structure/OTE/FVG/liquidity heuristics, EMA/RSI/ATR risk checks, plus 1h and 4h EMA trend alignment before publication. It does not yet cover every requested timeframe (1m/5m/30m/1D), news risk, or institutional order-flow data, and it does not guarantee a daily signal count.
- Each symbol scan now requests 15m, 1h and 4h candle sets. This increases Twelve Data API credit use; confirm the provider plan supports the resulting request rate before enabling frequent scans.
- Market symbols are mapped to Twelve Data identifiers (XAU/USD, BTC/USD, NDX). Provider coverage and plan limits vary; NAS100/NDX may be unavailable on the selected account. ASTER currently uses scheduled REST snapshots and cached 15-minute candles, not a true WebSocket stream.
- AI is an optional risk reviewer only; it does not generate price data or guarantee correctness.
- An in-app notification inbox records new-signal and TP/SL events. Telegram requires server secrets. Web Push uses VAPID and RFC 8291 aes128gcm encryption; users enable it from Notifications. On iPhone, users must add the site to the Home Screen and open the installed web app before granting notification permission (iOS/iPadOS 16.4+). Push delivery requires the additive `0003_web_push.sql` migration and all three VAPID secrets.
- Expired or suspended memberships are denied access to authenticated trading/data APIs; authentication identity and logout remain available so users can recover their accounts. Admin accounts bypass membership expiry.
- Signal publication is committed independently of notification delivery: an inbox or Telegram delivery failure is logged as a delivery issue and does not misreport an already-published signal as a failed scan.
- CI runs deterministic unit tests for MTF trend bias, partial-target backtest R-multiples, conservative stop-first handling, and malformed trade-level rejection.
- The historical backtest endpoint simulates entries using cached 15m candles, 25%/25%/50% partial exits, and a conservative stop-first assumption when stop and target touch in the same candle. Fees/slippage are excluded; this is a research aid, not proof of profitability.
- ABA KHQR/PayWay checkout still requires sandbox credentials and verified server callbacks before activation.
- Before deploying this release to an existing database, apply additive migrations `0002_packages_4_5_6.sql`, `0003_web_push.sql`, `0004_delivery_monitor.sql`, and `0005_security_rate_limits.sql` in order. They create only new tables and indexes and preserve existing records. The Worker references `aster_market_frames`, `aster_notifications`, `aster_push_subscriptions`, `aster_notification_preferences`, `aster_delivery_logs`, and `aster_rate_limits`.
- Package 9 records per-channel delivery outcomes (in-app, Web Push, Telegram), provides per-user notification preferences, and gives admins a 24-hour delivery summary, recent delivery log, device counts, and a global Push kill switch.
- Package 10 adds hashed per-IP rate limits for registration, login, admin bootstrap, push subscription/test and admin actions; caps JSON request bodies at 32 KB; validates email/password bounds and exact push-service hosts; blocks cross-origin mutations; and adds baseline browser security headers. Configure `RATE_LIMIT_SECRET` for keyed HMAC identifiers. Notification fan-out is processed in bounded batches of eight recipients.
- Streaming architecture, Twelve Data WebSocket entitlements, and commercial-use licensing gates are documented in [`docs/STREAMING_AND_LICENSE.md`](docs/STREAMING_AND_LICENSE.md).\n- The staging and production verification checklist is in [`docs/PRODUCTION_READINESS.md`](docs/PRODUCTION_READINESS.md).
- Package 12 market data validation and cache-refresh behavior are documented in [`docs/MARKET_DATA_RELIABILITY.md`](docs/MARKET_DATA_RELIABILITY.md).
- After deploying, run the read-only Worker smoke test with `node scripts/smoke-test.mjs https://YOUR-WORKER-URL` and run D1 diagnostics with `npx wrangler d1 execute aster-signal-production-db --remote --file=./scripts/production-check.sql`.
- Never enable live auto-scanning until the data provider returns valid, fresh candles for all desired symbols and the strategy has been forward-tested.
