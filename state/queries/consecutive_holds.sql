SELECT
  source,
  host_key,
  current_rps,
  max_rps,
  consecutive_clean,
  cooldown_until_utc,
  last_status_code,
  last_remaining_quota,
  updated_at_utc
FROM rate_limit_state
WHERE cooldown_until_utc IS NOT NULL
   OR consecutive_clean = 0
ORDER BY updated_at_utc DESC;
