-- Read-only production diagnostics. No rows are modified.
SELECT name AS required_table
FROM sqlite_master
WHERE type='table'
 AND name IN (
  'aster_users','aster_sessions','aster_signals','aster_signal_events',
  'aster_market_cache','aster_scan_runs','aster_market_frames',
  'aster_notifications','aster_push_subscriptions',
  'aster_notification_preferences','aster_delivery_logs','aster_rate_limits'
 )
ORDER BY name;

SELECT 'users' AS metric, COUNT(*) AS value FROM aster_users
UNION ALL SELECT 'signals', COUNT(*) FROM aster_signals
UNION ALL SELECT 'push_subscriptions', COUNT(*) FROM aster_push_subscriptions
UNION ALL SELECT 'delivery_logs', COUNT(*) FROM aster_delivery_logs
UNION ALL SELECT 'rate_limit_rows', COUNT(*) FROM aster_rate_limits;

SELECT status, COUNT(*) AS total
FROM aster_signals
GROUP BY status
ORDER BY status;

SELECT channel, status, COUNT(*) AS total
FROM aster_delivery_logs
WHERE created_at >= datetime('now','-24 hours')
GROUP BY channel, status
ORDER BY channel, status;

PRAGMA foreign_key_check;
