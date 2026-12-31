"""Local SQLite verification of the D1 migration; no live data or dependencies."""
import sqlite3
import unittest
from pathlib import Path

SQL = Path(__file__).resolve().parents[1] / "migrations" / "0001_initial.sql"

class SchemaTests(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.db.execute("PRAGMA foreign_keys=ON")
        self.db.executescript(SQL.read_text(encoding="utf-8"))

    def tearDown(self):
        self.db.close()

    def book(self, id_, start, end, status="confirmed"):
        self.db.execute("""INSERT INTO appointments
            (id,service_id,service_name,duration_minutes,starts_at,ends_at,
             customer_name,customer_email,status)
             VALUES(?,?,?,?,?,?,?,?,?)""",
            (id_, "corte-masculino", "Corte masculino", (end-start)//60,
             start, end, "Prueba", "test@example.invalid",status))

    def test_defaults_safe(self):
        self.assertEqual(self.db.execute("SELECT reservations_enabled FROM business_settings").fetchone(), (0,))
        self.assertEqual(self.db.execute("SELECT count(*) FROM weekly_hours").fetchone(), (0,))
        self.assertEqual(self.db.execute("SELECT count(*) FROM services WHERE duration_minutes IS NULL AND price_cop IS NULL").fetchone(), (9,))

    def test_overlap_and_adjacent(self):
        self.book("a", 0, 1800)
        with self.assertRaisesRegex(sqlite3.IntegrityError, "slot_unavailable"):
            self.book("b", 1200, 2400)
        self.book("c", 1800, 3600)

    def test_cancel_releases_slot(self):
        self.book("a", 0, 1800)
        self.db.execute("UPDATE appointments SET status='cancelled' WHERE id='a'")
        self.book("b", 0, 1800)

    def test_reschedule_overlap(self):
        self.book("a", 0, 1800)
        self.book("b", 1800, 3600)
        with self.assertRaisesRegex(sqlite3.IntegrityError, "slot_unavailable"):
            self.db.execute("UPDATE appointments SET starts_at=900, ends_at=2700 WHERE id='b'")

    def test_block(self):
        self.db.execute("INSERT INTO availability_blocks(id,starts_at,ends_at) VALUES('x',0,1800)")
        with self.assertRaisesRegex(sqlite3.IntegrityError, "slot_unavailable"):
            self.book("a", 900, 2700)
        self.book("b",1800,3600)
        with self.assertRaisesRegex(sqlite3.IntegrityError, "existing_appointment"):
            self.db.execute("INSERT INTO availability_blocks(id,starts_at,ends_at) VALUES('y',2000,4000)")

    def test_weekly_hours(self):
        self.db.execute("INSERT INTO weekly_hours(weekday,start_minute,end_minute) VALUES (1,480,720)")
        self.db.execute("INSERT INTO weekly_hours(weekday,start_minute,end_minute) VALUES (1,780,1020)")
        with self.assertRaisesRegex(sqlite3.IntegrityError,"overlapping_hours"):
            self.db.execute("INSERT INTO weekly_hours(weekday,start_minute,end_minute) VALUES (1,700,800)")

if __name__ == "__main__":
    unittest.main()
