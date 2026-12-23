import { StateStore } from "./sqlite_client";

export interface RateLimitState {
  source: string;
  host_key: string;
  current_rps: number;
  max_rps: number;
  consecutive_clean: number;
  cooldown_until_utc?: string;
  last_status_code?: number;
  last_remaining_quota?: number;
}

export const AIMD_CONFIG = {
  base_rps: 1.0,
  max_rps: 2.0,
  increment_step: 0.1,
  multiplier_on_429: 0.5,
  cooldown_seconds: 60,
};

export const readRateLimitState = (store: StateStore, source: string, host_key: string): RateLimitState => {
  return store.read<RateLimitState>(`SELECT * FROM rate_limit_state WHERE source = ? AND host_key = ?`, [source, host_key]) || {
    source,
    host_key,
    current_rps: AIMD_CONFIG.base_rps,
    max_rps: AIMD_CONFIG.max_rps,
    consecutive_clean: 0,
    cooldown_until_utc: null,
    last_status_code: undefined,
    last_remaining_quota: undefined,
  };
};

export const updatelRateLimitState = (store: StateStore, state: Partial<RateLimitState>) => {
  const current = readRateLimitState(store, state.source, state.host_key);
  const updated = { ...current, ...state } as RateLimitState;
  if (updated.cooldown_until_utc === null) {
    store.exec("DELETE FROM rate_limit_state WHERE source = ? AND host_key = ?", [state.source, state.host_key]);
  } else {
    store.exec(
      "UPDATE rate_limit_state SET current_rps = ?, max_rps = ?, consecutive_clean = ?, cooldown_until_utc = ?, last_status_code = ?, last_remaining_quota = ?, updated_at_utc = ? WHERE source = ? AND host_key = ?",
      [
        updated.current_rps,
        updated.max_rps,
        updated.consecutive_clean,
        updated.cooldown_until_utc!,
        updated.last_status_code,
        updated.last_remaining_quota,
        new Date().toISOString(),
        state.source,
        state.host_key
      ]
    );
  }
  return updated;
};

export const applyAIMD = (state: RateLimitState, status_code: number | undefined): RateLimitState => {
  if (status_code === 429) {
    const now = new Date().toISOString();
    return updatelRateLimitState(state, {
      current_rps: state.current_rps * AIMD_CONFIG.multiplier_on_429,
      cooldown_until_utc: new Date(Date.now() + AIMD_CONFIG.cooldown_seconds * 1000).toISOString(),
      last_status_code: status_code,
    });
  } else if (status_code === 200) {
    return updatelRateLimitState(state, {
      current_rps: Math.min(state.current_rps + AIMD_CONFIG.increment_step, state.max_rps),
      consecutive_clean: state.consecutive_clean + 1,
    });
  }
  return updatelRateLimitState(state, { last_status_code: status_code });
};

export const isCooldownActive = (state: RateLimitState): boolean => {
  return state.cooldown_until_utc !== null && new Date(state.cooldown_until_utc) > new Date();
};
