# ASTER SIGNAL

Hybrid AI + technical-analysis Forex signal platform.

## Confirmed product settings
- Markets: XAUUSD, BTCUSD, NAS100, USOIL
- Scan interval target: 60 seconds
- Styles: Scalping and Swing
- Confidence threshold: 85% target (not a win-rate guarantee)
- New registrations: 7-day trial
- Notifications: Website + Telegram
- Execution: alerts only; no automatic order execution

## Stack
- Cloudflare Workers
- Cloudflare D1
- Static frontend served through Workers Assets
- GitHub source control

## Initial setup
1. Create a Cloudflare D1 database and run `schema.sql`.
2. Configure the D1 binding and static assets in `wrangler.toml`.
3. Set secrets with `wrangler secret put`; never commit API tokens or bot tokens.
4. Configure a secure one-time owner bootstrap secret before creating the first owner.
5. Configure a reliable market-data provider before enabling scheduled scans.

## Important
The scanner must not fabricate market prices or signals. Until a supported live market-data provider is configured and validated, scanning stays disabled. Confidence is an internal score, not a probability of winning. Validate performance with backtesting and forward testing before publishing performance claims.

<!-- Cloudflare Git deployment trigger: 2026-12-18 -->
