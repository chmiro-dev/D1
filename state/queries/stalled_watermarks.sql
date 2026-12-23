SELECT
  w.source,
  w.endpoint,
  w.stage,
  w.cursor_kind,
  w.cursor_value,
  w.updated_at_utc AS watermark_updated_at,
  w.last_run_id,
  r.status AS last_run_status,
  r.created_at_utc AS last_run_created_at,
  rl.cooldown_until_utc
FROM watermarks w
LEFT JOIN runs r ON w.last_run_id = r.run_id
LEFT JOIN rate_limit_state rl ON w.source = rl.source AND w.endpoint = rl.host_key
WHERE (
  julianday('now') - julianday(w.updated_at_utc) > 1.0
  OR r.status IN ('partial_quarantine', 'failed')
)
AND (rl.cooldown_until_utc IS NULL OR rl.cooldown_until_utc <= datetime('now'))
ORDER BY w.updated_at_utc ASC;
