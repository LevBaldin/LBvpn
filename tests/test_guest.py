import importlib.util
import tempfile
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location("guest", Path(__file__).parents[1] / "server" / "guest.py")
guest = importlib.util.module_from_spec(spec)
spec.loader.exec_module(guest)


class GuestTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        guest.ROOT = Path(self.temp.name)
        guest.initialize()

    def tearDown(self):
        self.temp.cleanup()

    def test_issue_authenticate_and_hash(self):
        code, key = guest.issue("192.0.2.1")
        self.assertEqual(code, 201)
        self.assertTrue(guest.authenticate(key["username"], key["password"]))
        self.assertFalse(guest.authenticate(key["username"], "wrong"))
        self.assertNotIn(key["password"].encode(), (guest.ROOT / "guests.db").read_bytes())

    def test_expiry_and_revocation(self):
        _, key = guest.issue("192.0.2.1")
        with guest.database() as db:
            db.execute("UPDATE guests SET revoked=1")
        self.assertFalse(guest.authenticate(key["username"], key["password"]))
        with guest.database() as db:
            db.execute("UPDATE guests SET revoked=0, expires=0")
        self.assertFalse(guest.authenticate(key["username"], key["password"]))

    def test_rate_limit_per_source(self):
        for _ in range(10):
            self.assertEqual(guest.issue("192.0.2.1")[0], 201)
        self.assertEqual(guest.issue("192.0.2.1")[0], 429)
        self.assertEqual(guest.issue("192.0.2.2")[0], 201)


if __name__ == "__main__":
    unittest.main()
