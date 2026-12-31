ALTER TABLE business_settings ADD COLUMN booking_contact_email TEXT;
ALTER TABLE appointments ADD COLUMN is_test INTEGER NOT NULL DEFAULT 0 CHECK(is_test IN(0,1));
ALTER TABLE appointments ADD COLUMN consent_at INTEGER;
CREATE TABLE booking_rate_limits(key_hash TEXT PRIMARY KEY,window_start INTEGER NOT NULL,attempt_count INTEGER NOT NULL);
CREATE INDEX booking_rate_expiry ON booking_rate_limits(window_start);

-- Preview bookings must not send invitations or enter the Google outbox.
DROP TRIGGER calendar_queue_create;
DROP TRIGGER calendar_queue_update;
CREATE TRIGGER calendar_queue_create AFTER INSERT ON appointments
WHEN NEW.is_test=0 AND EXISTS(SELECT 1 FROM google_calendar_connection WHERE id=1)
BEGIN
  INSERT INTO calendar_sync_jobs(appointment_id) VALUES(NEW.id);
END;
CREATE TRIGGER calendar_queue_update AFTER UPDATE OF service_id,service_name,starts_at,ends_at,customer_email,status ON appointments
WHEN NEW.is_test=0 AND EXISTS(SELECT 1 FROM google_calendar_connection WHERE id=1)
BEGIN
  INSERT INTO calendar_sync_jobs(appointment_id) VALUES(NEW.id)
  ON CONFLICT(appointment_id) DO UPDATE SET revision=revision+1,attempts=0,next_attempt_at=unixepoch(),last_error=NULL;
END;

-- Recheck the live settings, service, time and weekly opening interval in the
-- same database write as each public or test booking. UTC-05 is Bogota local time.
CREATE TRIGGER enforce_public_booking BEFORE INSERT ON appointments
WHEN NEW.source='web' OR NEW.is_test=1
BEGIN
  SELECT CASE WHEN NEW.is_test=0 AND NOT EXISTS(
    SELECT 1 FROM business_settings s JOIN google_calendar_connection g ON g.id=1
    WHERE s.id=1 AND s.reservations_enabled=1 AND g.connected=1
      AND s.booking_contact_email IS NOT NULL AND NEW.consent_at IS NOT NULL
  ) THEN RAISE(ABORT,'booking_disabled') END;
  SELECT CASE WHEN NEW.starts_at<=unixepoch() OR NEW.starts_at>unixepoch()+91*86400
    OR (NEW.starts_at-18000)%900<>0
    OR NOT EXISTS(SELECT 1 FROM services s WHERE s.id=NEW.service_id AND s.active=1
      AND s.duration_minutes=NEW.duration_minutes AND s.name=NEW.service_name AND s.price_cop IS NEW.price_cop)
    OR NOT EXISTS(SELECT 1 FROM weekly_hours h
      WHERE h.weekday=CASE CAST(strftime('%w',NEW.starts_at-18000,'unixepoch') AS INTEGER) WHEN 0 THEN 7 ELSE CAST(strftime('%w',NEW.starts_at-18000,'unixepoch') AS INTEGER) END
      AND h.start_minute*60<=(NEW.starts_at-18000)%86400
      AND h.end_minute*60>=(NEW.starts_at-18000)%86400+(NEW.ends_at-NEW.starts_at)
    )
  THEN RAISE(ABORT,'slot_unavailable') END;
END;
