-- ASTER SIGNAL TP4/TP5 lifecycle foundation.
-- Additive only: preserves all existing signal rows and their current TP1-TP3 history.
ALTER TABLE aster_signals ADD COLUMN tp4 REAL;
ALTER TABLE aster_signals ADD COLUMN tp5 REAL;
ALTER TABLE aster_signals ADD COLUMN tp4_hit_at TEXT;
ALTER TABLE aster_signals ADD COLUMN tp5_hit_at TEXT;

-- Backfill legacy signals using the existing entry-to-stop risk distance.
-- These are derived plan levels for historical compatibility, not claims that targets were hit.
UPDATE aster_signals
SET tp4 = CASE WHEN direction = 'BUY' THEN entry + 4 * ABS(entry - stop_loss) ELSE entry - 4 * ABS(entry - stop_loss) END,
    tp5 = CASE WHEN direction = 'BUY' THEN entry + 5 * ABS(entry - stop_loss) ELSE entry - 5 * ABS(entry - stop_loss) END
WHERE tp4 IS NULL OR tp5 IS NULL;

-- Mark only still-open legacy setups as five-target plans. Closed TP3 records retain
-- their original three-target performance assumptions and are never reopened.
UPDATE aster_signals
SET analysis_json = json_set(COALESCE(NULLIF(analysis_json,''),'{}'),'$.targetR',json('[1,2,3,4,5]'))
WHERE closed_at IS NULL AND status IN ('ACTIVE','TP1 HIT','TP2 HIT');
