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

**Back up D1 before any production schema change.** Never drop, rename, truncate, reset, or overwrite existing user/session/membership data.

The production migration ledger and current columns must be inspected before choosing a migration. The earlier audit documented a legacy database, but later manual migrations may already have changed the live schema. Do not blindly replay migrations 0001–0006.

Read-only inspection examples:

```sql
PRAGMA table_info(aster_signals);
SELECT name FROM sqlite_master WHERE type='table' ORDER BY name;
```

If a migration ledger exists in this database, inspect its applied migration names as well. Compare the actual production schema with each migration; do not infer applied status from Git history alone.

### TP4 / TP5 migration 0007

The new file `migrations/0007_tp4_tp5_targets.sql` adds `tp4`, `tp5`, `tp4_hit_at`, and `tp5_hit_at`, backfills derived target levels, and marks only still-open legacy signals for five-target handling. Closed legacy TP3 signals remain closed and retain their original performance assumptions.

Apply migration 0007 **exactly once only if all four columns are absent and the production data/schema review confirms it has not already been applied**:

```bash
npx wrangler d1 execute aster-signal-production-db --remote --file=./migrations/0007_tp4_tp5_targets.sql
```

If any of those columns already exist, or the schema is only partially migrated, stop and reconcile the actual schema before running SQL. Do not run the file again after a successful application: its `ALTER TABLE ADD COLUMN` statements are intentionally non-repeatable.

Do not deploy the Worker code that expects TP4/TP5 until this migration is safely confirmed. This repository's deploy workflow does not automatically apply D1 migrations.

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

After migrations and required secrets are configured, use the GitHub Actions **Deploy ASTER SIGNAL to Cloudflare** workflow manually. Set `confirm_tp4_tp5_migration=true` only after backing up production D1 and verifying that migration 0007 was applied exactly once (or that all four columns are already present and reconciled). The workflow intentionally does not deploy on a push to `main`; a merge cannot silently deploy code that expects TP4/TP5 columns.

This confirmation is an operator attestation, not an automatic database inspection. If the production schema is uncertain or partially migrated, leave it false and reconcile the database first. After confirmation, the workflow deploys and runs the production smoke test.

Create the first admin with `POST /api/admin/bootstrap` using a unique username (3–24 letters, numbers, or underscores), email, and a password of at least 8 characters. Remove `ADMIN_BOOTSTRAP_KEY` immediately after successful creation. Sign in normally.

## 5. Smoke test and D1 diagnostics

```bash
node scripts/smoke-test.mjs https://aster-signal.darayuthhvom.workers.dev
npx wrangler d1 execute aster-signal-production-db --remote --file=./scripts/production-check.sql
```

The health endpoint must report `database: "connected"` and `schema: "ready"`. Smoke tests check API health, schema, market API response, anonymous access protection, PWA assets, and security headers. D1 diagnostics are read-only.

## 6. External integrations

- Confirm Twelve Data coverage and fresh candles for XAUUSD and BTCUSD before enabling scanning. NAS100/NDX and Forex pairs are explicitly disabled until the provider plan entitlement and quota are verified. Market scanning remains disabled until `MARKET_DATA_API_KEY` is configured.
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
