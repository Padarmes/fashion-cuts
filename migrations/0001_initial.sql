-- Fashion Cuts | Initial D1 schema
-- UTC Unix timestamps in seconds; local schedules use America/Bogota.
CREATE TABLE business_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  name TEXT NOT NULL,
  city TEXT NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'America/Bogota',
  opening_override TEXT NOT NULL DEFAULT 'automatic' CHECK (opening_override IN ('automatic','open','closed')),
  reservations_enabled INTEGER NOT NULL DEFAULT 0 CHECK (reservations_enabled IN (0,1)),
  instagram_url TEXT,
  facebook_url TEXT,
  tiktok_url TEXT,
  whatsapp_url TEXT,
  address TEXT,
  updated_at INTEGER NOT NULL DEFAULT (unixepoch())
);

INSERT INTO business_settings(id,name,city) VALUES (1,'Fashion Cuts','Garzón, Huila');

CREATE TABLE services (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 100),
  category TEXT NOT NULL CHECK (category IN ('cabello','belleza','depilacion','otros')),
  description TEXT NOT NULL DEFAULT '',
  duration_minutes INTEGER CHECK (duration_minutes IS NULL OR duration_minutes BETWEEN 5 AND 720),
  price_cop INTEGER CHECK (price_cop IS NULL OR price_cop >= 0),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  display_order INTEGER NOT NULL DEFAULT 0
);

-- Neither prices nor durations are known; appointments stay disabled.
INSERT INTO services(id,name,category,display_order) VALUES
  ('corte-masculino','Corte masculino','cabello',10),
  ('corte-femenino','Corte femenino','cabello',20),
  ('cepillado','Cepillado','cabello',30),
  ('keratina','Keratina','cabello',40),
  ('tintes','Tintes','cabello',50),
  ('maquillaje','Maquillaje','belleza',60),
  ('depilacion-cejas','Depilación de cejas','depilacion',70),
  ('depilacion-rostro','Depilación con cera de rostro','depilacion',80),
  ('depilacion-axilas','Depilación con cera de axilas','depilacion',90);

-- ISO weekday (Monday=1, Sunday=7); minutes after local midnight.
-- Multiple non-overlapping intervals per day allow breaks. Empty until owner configures.
CREATE TABLE weekly_hours (
  id INTEGER PRIMARY KEY,
  weekday INTEGER NOT NULL CHECK (weekday BETWEEN 1 AND 7),
  start_minute INTEGER NOT NULL CHECK (start_minute BETWEEN 0 AND 1439),
  end_minute INTEGER NOT NULL CHECK (end_minute BETWEEN 1 AND 1440),
  CHECK (end_minute > start_minute),
  UNIQUE (weekday,start_minute,end_minute)
);

CREATE TRIGGER hours_no_overlap_insert BEFORE INSERT ON weekly_hours
WHEN EXISTS (SELECT 1 FROM weekly_hours h WHERE h.weekday=NEW.weekday
  AND h.start_minute<NEW.end_minute AND h.end_minute>NEW.start_minute)
BEGIN SELECT RAISE(ABORT,'overlapping_hours'); END;

CREATE TRIGGER hours_no_overlap_update BEFORE UPDATE ON weekly_hours
WHEN EXISTS (SELECT 1 FROM weekly_hours h WHERE h.id<>OLD.id AND h.weekday=NEW.weekday
  AND h.start_minute<NEW.end_minute AND h.end_minute>NEW.start_minute)
BEGIN SELECT RAISE(ABORT,'overlapping_hours'); END;

CREATE TABLE appointments (
  id TEXT PRIMARY KEY,
  service_id TEXT NOT NULL REFERENCES services(id) ON DELETE RESTRICT,
  service_name TEXT NOT NULL,
  duration_minutes INTEGER NOT NULL CHECK (duration_minutes BETWEEN 5 AND 720),
  price_cop INTEGER CHECK (price_cop IS NULL OR price_cop >= 0),
  starts_at INTEGER NOT NULL,
  ends_at INTEGER NOT NULL CHECK (ends_at > starts_at),
  customer_name TEXT NOT NULL CHECK (length(trim(customer_name)) BETWEEN 1 AND 100),
  customer_email TEXT NOT NULL CHECK (length(customer_email) BETWEEN 3 AND 254),
  customer_phone TEXT CHECK (customer_phone IS NULL OR length(customer_phone)<=32),
  status TEXT NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed','cancelled','completed','no_show')),
  source TEXT NOT NULL DEFAULT 'web' CHECK (source IN ('web','owner')),
  calendar_event_id TEXT UNIQUE,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
  CHECK (ends_at-starts_at=duration_minutes*60)
);

CREATE INDEX appointments_time ON appointments(starts_at,ends_at) WHERE status<>'cancelled';
CREATE INDEX appointments_service ON appointments(service_id);

CREATE TABLE availability_blocks (
  id TEXT PRIMARY KEY,
  starts_at INTEGER NOT NULL,
  ends_at INTEGER NOT NULL CHECK (ends_at > starts_at),
  reason TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);

CREATE INDEX blocks_time ON availability_blocks(starts_at,ends_at);

-- Half-open intervals [start,end): back-to-back bookings are allowed.
-- The checks run within the write, rather than relying on a prior availability read.
CREATE TRIGGER appointment_no_overlap_insert BEFORE INSERT ON appointments
WHEN NEW.status<>'cancelled' AND (
  EXISTS(SELECT 1 FROM appointments a WHERE a.status<>'cancelled'
    AND a.starts_at<NEW.ends_at AND a.ends_at>NEW.starts_at)
  OR EXISTS(SELECT 1 FROM availability_blocks b
    WHERE b.starts_at<NEW.ends_at AND b.ends_at>NEW.starts_at)
)
BEGIN SELECT RAISE(ABORT,'slot_unavailable'); END;

CREATE TRIGGER appointment_no_overlap_update BEFORE UPDATE ON appointments
WHEN NEW.status<>'cancelled' AND (
  EXISTS(SELECT 1 FROM appointments a WHERE a.id<>OLD.id AND a.status<>'cancelled'
    AND a.starts_at<NEW.ends_at AND a.ends_at>NEW.starts_at)
  OR EXISTS(SELECT 1 FROM availability_blocks b
    WHERE b.starts_at<NEW.ends_at AND b.ends_at>NEW.starts_at)
)
BEGIN SELECT RAISE(ABORT,'slot_unavailable'); END;

CREATE TRIGGER block_no_appointment_insert BEFORE INSERT ON availability_blocks
WHEN EXISTS(SELECT 1 FROM appointments a WHERE a.status<>'cancelled'
  AND a.starts_at<NEW.ends_at AND a.ends_at>NEW.starts_at)
BEGIN SELECT RAISE(ABORT,'existing_appointment'); END;

CREATE TRIGGER block_no_appointment_update BEFORE UPDATE ON availability_blocks
WHEN EXISTS(SELECT 1 FROM appointments a WHERE a.status<>'cancelled'
  AND a.starts_at<NEW.ends_at AND a.ends_at>NEW.starts_at)
BEGIN SELECT RAISE(ABORT,'existing_appointment'); END;
