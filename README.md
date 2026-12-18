# ASTER SIGNAL — Production Release

ASTER SIGNAL is a Cloudflare Worker + Static Assets + D1 trading-signal application. It includes secure accounts, admin bootstrap, a rule-based ICT/SMC-inspired setup screener, signal lifecycle tracking, cached market data, in-app notifications, optional Telegram/Web Push/AI review, and a PWA shell.

## Current runtime behavior

- Market data is currently Twelve Data REST snapshots, cached in D1. The chart checks the cached snapshot periodically; it is **not** a live WebSocket/tick stream.
- Scanner schedule is every five minutes, with internal throttling. A provider key and valid coverage for each symbol are required.
- XAUUSD maps to XAU/USD, BTCUSD to BTC/USD, and NAS100 to NDX. Confirm actual provider entitlement for each instrument.
- Strategy output is a rule-based research tool, not verified financial performance or a guarantee of profitable signals.

## Production database migration

The existing Cloudflare D1 database was inspected before rollout. It contains the legacy tables `users`, `sessions`, `signals`, `notifications`, `scan_runs`, and `settings`. At audit time, the first five tables contained zero rows and `settings` contained seven rows.

**Keep the legacy tables. Do not drop, rename, truncate, or reset them.** Migration `0001_core_legacy_bridge.sql` creates the new `aster_*` core tables and copies legacy key/value settings into `aster_settings` with `INSERT OR IGNORE`. The legacy `settings` table remains intact. Migrations `0002`–`0005` add the feature tables used by the current Worker.

Back up D1 before applying the migrations. Run the six files in this exact order:

```bash
npx wrangler d1 execute aster-signal-production-db --remote --file=./migrations/0001_core_legacy_bridge.sql
npx wrangler d1 execute aster-signal-production-db --remote --file=./migrations/0002_packages_4_5_6.sql
npx wrangler d1 execute aster-signal-production-db --remote --file=./migrations/0003_web_push.sql
npx wrangler d1 execute aster-signal-production-db --remote --file=./migrations/0004_delivery_monitor.sql
npx wrangler d1 execute aster-signal-production-db --remote --file=./migrations/0005_security_rate_limits.sql
npx wrangler d1 execute aster-signal-production-db --remote --file=./migrations/0006_username_auth.sql
```

Migrations `0001`–`0005` are additive and safe to rerun. Migration `0006` adds the username column with `ALTER TABLE`; apply it **exactly once** after confirming the column does not already exist. It backfills unique usernames for existing accounts and does not change passwords, sessions, emails, or membership records. Do not run `schema.sql` on the existing production database; it is for a fresh database only.

## Cloudflare Worker secrets

Set secrets in the Worker settings or with `npx wrangler secret put SECRET_NAME`. Never commit secret values or put them in frontend code.

Required to activate market scanning:
- `MARKET_DATA_API_KEY` — Twelve Data API key.

Recommended security:
- `RATE_LIMIT_SECRET` — strong random secret used for HMAC-hashed rate-limit identifiers. Until it is set, the Worker can use the configured bootstrap secret as the HMAC key; set `RATE_LIMIT_SECRET` before removing `OWNER_SETUP_SECRET`.
- `ADMIN_BOOTSTRAP_KEY` or the existing `OWNER_SETUP_SECRET` — temporary strong secret used only for first admin creation; remove the configured bootstrap secret after the first admin is created.

Optional integrations:
- `OPENAI_API_KEY` — optional AI risk review; default model is `gpt-4o-mini`, override with `OPENAI_MODEL`.
- `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` — optional Telegram alerts.
- `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` — optional iPhone/PWA Web Push.

Never paste keys into chat or commit them to GitHub. Use Cloudflare's encrypted secret settings.

## Deploy and first admin

After the database migrations and secrets are configured:

```bash
npx wrangler deploy
```

Create the first admin exactly once with `POST /api/admin/bootstrap` and JSON body `{ "key": "...", "username": "owner_name", "email": "...", "password": "..." }`. Username must be 3–24 lowercase letters, numbers, or underscores after normalization. Use a password of at least 8 characters. Remove `ADMIN_BOOTSTRAP_KEY` after the first admin has been created. Then sign in through the app.

## Verify the production release

1. `GET /api/health` must report `database: "connected"` and `schema: "ready"`.
2. Run `node scripts/smoke-test.mjs https://aster-signal.darayuthhvom.workers.dev`.
3. Run read-only D1 diagnostics:
   `npx wrangler d1 execute aster-signal-production-db --remote --file=./scripts/production-check.sql`.
4. Verify register/login, admin-only routes, signal scan, lifecycle events, and history.
5. Test Telegram only after its two secrets are configured.
6. Test Web Push only after all VAPID secrets are configured and an iPhone/iPad has installed the PWA to Home Screen.
7. Confirm valid fresh market data independently for XAUUSD, BTCUSD, and NAS100/NDX before enabling scheduled scanning.

## Live streaming and licensing

See [docs/STREAMING_AND_LICENSE.md](docs/STREAMING_AND_LICENSE.md). Do not label cached REST snapshots as streaming. Do not expose a provider key in the browser. Customer-facing market data may require a commercial/business license and explicit WebSocket entitlement.

## Documentation

- [Production readiness runbook](docs/PRODUCTION_READINESS.md)
- [Market data reliability](docs/MARKET_DATA_RELIABILITY.md)
- [Streaming and commercial licensing gate](docs/STREAMING_AND_LICENSE.md)
- [ABA PayWay integration requirements and release gate](docs/PAYWAY_INTEGRATION_GATE.md)

## Safety and limitations

- The trading engine is a transparent rule-based baseline, not a verified profitable strategy.
- Historical backtests exclude fees/slippage and are not proof of profitability.
- Do not force a daily signal count or publish stale/invalid setups.
- ABA KHQR/PayWay is not active until valid sandbox/production credentials and verified server callbacks are configured.
- Never drop or truncate production D1 tables as a deployment workaround.
