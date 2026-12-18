# ASTER SIGNAL — Production Readiness Runbook

This runbook is the required staging gate for Package 10. A green GitHub Actions run validates syntax, unit tests, browser JavaScript syntax, and additive migration behavior. It does **not** prove that Cloudflare secrets, the remote D1 database, external providers, or iPhone push are configured correctly.

## 1. Before deployment

- [ ] Confirm the Cloudflare Worker is named `aster-signal`, uses `src/index.js`, and has the `ASSETS` binding pointing to `./public`.
- [ ] Confirm the D1 binding `DB` points to `aster-signal-production-db`.
- [ ] Configure secrets through Wrangler; never add secret values to Git:
  - `MARKET_DATA_API_KEY`
  - `ADMIN_BOOTSTRAP_KEY` (only until first admin is created; remove afterwards)
  - `RATE_LIMIT_SECRET` (recommended strong random secret; HMAC protects stored rate-limit identifiers)
  - `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` (optional)
  - `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (optional)
  - `OPENAI_API_KEY` (optional)
- [ ] Confirm the market-data account supports the symbols and timeframes used by the scanner.\n- [ ] If data is displayed to ASTER customers, confirm a commercial-use market-data license; personal/internal-use plans are not sufficient.\n- [ ] Do not enable streaming until the provider account supports the required business WebSocket access and all three symbols are confirmed.

## 2. Existing D1 database migration

Back up the database before applying any production migration. These are additive migrations; do not run a database reset or drop existing tables.

Apply in order:

```bash
npx wrangler d1 execute aster-signal-production-db --remote --file=./migrations/0002_packages_4_5_6.sql
npx wrangler d1 execute aster-signal-production-db --remote --file=./migrations/0003_web_push.sql
npx wrangler d1 execute aster-signal-production-db --remote --file=./migrations/0004_delivery_monitor.sql
npx wrangler d1 execute aster-signal-production-db --remote --file=./migrations/0005_security_rate_limits.sql
```

Verify expected tables exist before deploying: `aster_market_frames`, `aster_notifications`, `aster_push_subscriptions`, `aster_notification_preferences`, `aster_delivery_logs`, and `aster_rate_limits`.

## 3. Deploy and smoke test

```bash
npx wrangler deploy
```

- [ ] `GET /api/health` reports database connected.
- [ ] Create the first admin once using `POST /api/admin/bootstrap`; then remove `ADMIN_BOOTSTRAP_KEY`.
- [ ] Admin login succeeds; invalid password fails without revealing whether an email exists.
- [ ] Registration enforces valid email and 10–128 character passwords.
- [ ] Cross-origin mutation attempts are rejected.
- [ ] Oversized JSON requests are rejected with HTTP 413.
- [ ] Repeated login/register/scan attempts receive HTTP 429 at configured thresholds.
- [ ] Admin-only delivery and account APIs return HTTP 403 to normal users.
- [ ] Push endpoint validation rejects non-HTTPS, unexpected hosts, credentials, fragments, and nonstandard ports.
- [ ] A test signal can be published in staging and correctly creates an in-app event.
- [ ] Telegram and Web Push are tested only after their secrets are configured.
- [ ] iPhone test: add the PWA to Home Screen, open the installed app, grant permission, then send a test push.

## 4. Automated read-only smoke tests

After deploying the Worker, run the HTTP smoke test against its HTTPS Worker URL:

```bash
node scripts/smoke-test.mjs https://YOUR-WORKER-URL
```

It checks Worker health and D1 connectivity, public market API response, anonymous access protection, static PWA assets, and baseline security headers. It does not create accounts, change settings, publish signals, or send notifications.

Run read-only D1 diagnostics after all migrations:

```bash
npx wrangler d1 execute aster-signal-production-db --remote --file=./scripts/production-check.sql
```

Review the required table list, aggregate counts, signal lifecycle totals, 24-hour delivery totals, and foreign-key check output. Do not paste credentials, session cookies, or subscription endpoints into logs or support messages.

## 5. Trading safety checks

- [ ] Verify fresh candles from the market provider for XAUUSD, BTCUSD, and NAS100 independently.
- [ ] Confirm provider timestamps, symbol mapping, candle continuity, and higher-timeframe confirmations.
- [ ] Run forward testing before enabling live trading or using signals with real funds.
- [ ] Confirm active signal lifecycle transitions and event logs against a known test scenario.
- [ ] Review API credit usage and Cloudflare Worker execution duration with multiple users.
- [ ] Do not treat a historical backtest as proof of profitability; fees, slippage, spread, and execution differences must be considered.

## 6. Rollback

If smoke tests fail, roll back the Worker deployment to the previous known-good version. Do not drop or truncate D1 tables. The Package 10 migration can remain in place because it only adds the rate-limit table and index; preserve existing data during any remediation.
