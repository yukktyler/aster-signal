# ASTER SIGNAL — Production Readiness Runbook

A green GitHub Actions run validates code syntax, unit tests, browser JavaScript syntax, and additive migration behavior. It does not prove that Cloudflare secrets, the remote D1 database, external providers, or iPhone push are configured correctly.

## 1. Current Cloudflare audit

Read-only inspection on 2026-12-18 confirmed:

- Worker `aster-signal` is deployed at `https://aster-signal.darayuthhvom.workers.dev/`.
- GitHub deployment source is `yukktyler/aster-signal`, branch `main`.
- D1 binding `DB` points to `aster-signal-production-db`; static assets binding is `ASSETS`.
- Cron is `*/5 * * * *`.
- Only the secret name `OWNER_SETUP_SECRET` was visible as configured; no secret values were viewed.
- The legacy D1 tables `users`, `sessions`, `signals`, `notifications`, and `scan_runs` each contained zero rows; `settings` contained seven rows.
- The current Worker expects the new `aster_*` schema. The legacy schema alone is not sufficient.

## 2. Required additive migration sequence

**Back up D1 before applying any production migration.** Do not drop, rename, truncate, or reset legacy tables.

Apply all migrations in order:

```bash
npx wrangler d1 execute aster-signal-production-db --remote --file=./migrations/0001_core_legacy_bridge.sql
npx wrangler d1 execute aster-signal-production-db --remote --file=./migrations/0002_packages_4_5_6.sql
npx wrangler d1 execute aster-signal-production-db --remote --file=./migrations/0003_web_push.sql
npx wrangler d1 execute aster-signal-production-db --remote --file=./migrations/0004_delivery_monitor.sql
npx wrangler d1 execute aster-signal-production-db --remote --file=./migrations/0005_security_rate_limits.sql
npx wrangler d1 execute aster-signal-production-db --remote --file=./migrations/0006_username_auth.sql
```

Migration 0001 creates the missing core `aster_*` tables and copies legacy key/value settings into `aster_settings`. Legacy tables remain unchanged. Migration 0006 adds and backfills the username column and must be applied **exactly once** after confirming it is not already present; migrations 0001–0005 are safe to rerun. The current audit found no legacy user, session, signal, notification, or scan-run rows to convert. Do not run `schema.sql` on this existing database; it is intended for a fresh installation.

## 3. Configure Worker secrets

Use Cloudflare's encrypted Worker secret settings or `npx wrangler secret put NAME`. Never add values to Git or frontend code.

Required for market scanning:
- `MARKET_DATA_API_KEY`

Required before creating the first administrator:
- `ADMIN_BOOTSTRAP_KEY` or the existing `OWNER_SETUP_SECRET` — temporary strong secret. The Worker accepts either name for first-admin setup.

Recommended:
- `RATE_LIMIT_SECRET`; until it is set, the Worker can use the configured bootstrap secret as the HMAC key. Set `RATE_LIMIT_SECRET` before removing `OWNER_SETUP_SECRET`.

Optional:
- `OPENAI_API_KEY` (AI risk review)
- `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`
- `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`

Never ask the user to paste secret values into chat. Use the Cloudflare dashboard or Wrangler's secure prompt.

## 4. Deploy

After migrations and required secrets are configured:

```bash
npx wrangler deploy
```

Create the first admin with `POST /api/admin/bootstrap` using a unique username (3–24 letters, numbers, or underscores), email, and a password of at least 8 characters. Remove `ADMIN_BOOTSTRAP_KEY` immediately after successful creation. Sign in normally.

## 5. Smoke test and D1 diagnostics

```bash
node scripts/smoke-test.mjs https://aster-signal.darayuthhvom.workers.dev
npx wrangler d1 execute aster-signal-production-db --remote --file=./scripts/production-check.sql
```

The health endpoint must report `database: "connected"` and `schema: "ready"`. Smoke tests check API health, schema, market API response, anonymous access protection, PWA assets, and security headers. D1 diagnostics are read-only.

## 6. External integrations

- Confirm Twelve Data coverage and fresh candles for XAUUSD, BTCUSD, and NAS100/NDX. Market scanning remains disabled until `MARKET_DATA_API_KEY` is configured.
- Confirm commercial market-data rights before displaying data to paying customers.
- Configure Telegram and VAPID only when those integrations are ready; test each end-to-end.
- True WebSocket streaming is not enabled. See [STREAMING_AND_LICENSE.md](STREAMING_AND_LICENSE.md).
- ABA KHQR/PayWay requires valid merchant credentials and verified server callbacks before activation.

## 7. Trading safety

- Forward-test before relying on signals with real funds.
- Verify candle timestamps, continuity, higher-timeframe confirmation, and signal lifecycle transitions.
- Historical backtests exclude fees/slippage and do not prove profitability.
- Never force weak setups to reach a target daily signal count.

## 8. Rollback

If a smoke test fails, roll back the Worker to the previous known-good deployment. Keep all D1 tables and rows intact. The migrations are additive; do not attempt rollback by dropping tables.
