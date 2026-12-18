# ASTER SIGNAL

A clean rebuild of ASTER SIGNAL in the existing repository.

## Stack
- Cloudflare Workers + Static Assets
- Cloudflare D1 (existing database binding retained)
- PWA-ready static frontend
- Real market data and AI scanning are intentionally disabled until provider credentials and verified adapters are configured.

## Local development
```bash
npm install
npx wrangler dev
```

## Deploy
```bash
npx wrangler deploy
```

## Database safety
`schema.sql` contains additive `CREATE TABLE IF NOT EXISTS` statements only. It does not drop, truncate, or overwrite existing tables. Review it before applying:
```bash
npx wrangler d1 execute aster-signal-production-db --remote --file=./schema.sql
```

## Required secrets before enabling live services
- `MARKET_DATA_API_KEY` (supported provider adapter still needs configuration)
- `OPENAI_API_KEY` (AI evaluation)
- `TELEGRAM_BOT_TOKEN` (optional alerts)

Never put secrets in frontend code or commit them to GitHub.

## Current implementation status
The current rebuild is a minimal, responsive product foundation with branding, navigation, PWA metadata, Worker health endpoint, and additive database schema. Authentication, verified market-data adapters, signal generation, target tracking, notifications, billing, and admin workflows are separate implementation phases. The scanner stays OFF until real providers and end-to-end tests are in place.
