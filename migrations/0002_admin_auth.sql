-- Only hashed opaque session tokens are persisted; password lives in a Worker secret.
CREATE TABLE owner_sessions (
  token_hash TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE INDEX owner_sessions_expiry ON owner_sessions(expires_at);
CREATE TABLE owner_login_limits (
  key_hash TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL,
  attempt_count INTEGER NOT NULL CHECK(attempt_count >= 1)
);
CREATE INDEX owner_login_limits_expiry ON owner_login_limits(window_start);
