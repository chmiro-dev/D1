# ADR-004: Adaptive AIMD Pacing & Cooldown State

## Context
Upstream targets return varying rate limits and HTTP 429 backoff signals.

## Decision
Implement Additive Increase / Multiplicative Decrease (AIMD) flow control backed by `rate_limit_state` in SQLite. Enforce lockouts using `cooldown_until_utc` before making remote requests.
