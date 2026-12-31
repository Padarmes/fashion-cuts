-- OAuth state is single-use and bound to a private owner session.
CREATE TABLE calendar_oauth_states (
  state_hash TEXT PRIMARY KEY,
  session_hash TEXT NOT NULL,
  verifier TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE TABLE google_calendar_connection (
  id INTEGER PRIMARY KEY CHECK(id=1),
  calendar_id TEXT NOT NULL,
  refresh_cipher TEXT NOT NULL,
  connected INTEGER NOT NULL CHECK(connected IN(0,1)),
  updated_at INTEGER NOT NULL DEFAULT(unixepoch())
);
-- Durable outbox. Changes are recorded atomically with the appointment.
CREATE TABLE calendar_sync_jobs (
  appointment_id TEXT PRIMARY KEY REFERENCES appointments(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL DEFAULT 1,
  done_revision INTEGER NOT NULL DEFAULT 0,
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at INTEGER NOT NULL DEFAULT(unixepoch()),
  lease_until INTEGER NOT NULL DEFAULT 0,
  last_error TEXT
);
CREATE INDEX calendar_jobs_due ON calendar_sync_jobs(next_attempt_at,lease_until);
CREATE TRIGGER calendar_queue_create AFTER INSERT ON appointments
WHEN EXISTS(SELECT 1 FROM google_calendar_connection WHERE id=1)
BEGIN
  INSERT INTO calendar_sync_jobs(appointment_id) VALUES(NEW.id);
END;
CREATE TRIGGER calendar_queue_update AFTER UPDATE OF service_id,service_name,starts_at,ends_at,customer_email,status ON appointments
WHEN EXISTS(SELECT 1 FROM google_calendar_connection WHERE id=1)
BEGIN
  INSERT INTO calendar_sync_jobs(appointment_id) VALUES(NEW.id)
  ON CONFLICT(appointment_id) DO UPDATE SET revision=revision+1,attempts=0,next_attempt_at=unixepoch(),last_error=NULL;
END;
