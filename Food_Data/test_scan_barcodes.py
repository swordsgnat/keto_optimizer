"""
Tests for scan_barcodes.py.

Run from the repository root:
    python -m unittest discover -s Food_Data -v
"""

import json
import shutil
import socket
import ssl
import tempfile
import threading
import unittest
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

import food_data as fd
import lookup_barcode as lb
import scan_barcodes as scan

CREAM = ["HEAVY CREAM", "DAIRY", "ml", 340, 36, 2, 3, 0, 15, "ml", "1 Tbsp", 9, 2024, None]


class ScanServerTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        fd.write_output(self.folder, [], {"00036000291452": CREAM}, {"branded": "2026-10-29"})
        self.log = self.folder / "scans.jsonl"
        self.page = self.folder / "page.html"
        self.page.write_text("<p>scan</p>", encoding="utf-8")
        self.handler = scan.make_handler(lb.Lookup(self.folder), self.log, self.page, echo=lambda line: None)

    def start(self, server):
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        return server.server_address[1]

    def events(self):
        return [json.loads(line) for line in self.log.read_text(encoding="utf-8").splitlines()]

    def error(self, request):
        """The HTTP error status a request gets."""
        with self.assertRaises(HTTPError) as caught:
            urlopen(request)
        caught.exception.close()
        return caught.exception.code

    def test_page_lookups_and_verdicts(self):
        base = f"http://127.0.0.1:{self.start(scan.Server(('127.0.0.1', 0), self.handler))}"
        self.assertEqual(urlopen(base + "/").read(), b"<p>scan</p>")
        answer = json.loads(urlopen(base + "/lookup?code=036000291452&source=camera").read())
        self.assertEqual(answer["code"], "036000291452")
        self.assertIn("HEAVY CREAM — DAIRY", answer["report"])
        self.assertEqual(answer["report"], lb.report(lb.Lookup(self.folder), "036000291452"))
        verdict = {"code": "036000291452", "verdict": "differs", "note": "carbs 1 g"}
        request = Request(base + "/verdict", data=json.dumps(verdict).encode(),
                          headers={"Content-Type": "application/json"})
        self.assertEqual(urlopen(request).status, 204)
        for body in (b'{"code": "1", "verdict": "maybe"}', b"[]", b"not json"):
            self.assertEqual(self.error(Request(base + "/verdict", data=body)), 400)
        self.assertEqual(self.error(base + "/elsewhere"), 404)
        events = self.events()
        self.assertEqual([(e["event"], e["code"]) for e in events],
                         [("lookup", "036000291452"), ("verdict", "036000291452")])
        self.assertEqual((events[0]["source"], events[1]["verdict"], events[1]["note"]),
                         ("camera", "differs", "carbs 1 g"))

    def test_typed_digits_get_the_same_help_as_lookup_barcode(self):
        base = f"http://127.0.0.1:{self.start(scan.Server(('127.0.0.1', 0), self.handler))}"
        answer = json.loads(urlopen(base + "/lookup?code=3600029145").read())   # the 10 large digits
        self.assertIn("looks like 036000291452 with the small first and last digits added", answer["report"])
        self.assertEqual(self.events()[0]["source"], "typed")

    def test_summary(self):
        self.assertEqual(scan.summary("036000291452  (looked up as 00036000291452)\n  HEAVY CREAM\n  more"),
                         "036000291452  (looked up as 00036000291452) HEAVY CREAM")

    @unittest.skipIf(shutil.which("openssl") is None and not any(p.exists() for p in scan.GIT_OPENSSL),
                     "needs openssl")
    def test_phones_get_https_and_a_stalled_handshake_holds_up_nothing(self):
        cert, key = scan.certificate(["127.0.0.1"], self.folder / "certificate")
        context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        context.load_cert_chain(cert, key)
        port = self.start(scan.PhoneServer(("127.0.0.1", 0), self.handler, context))
        stalled = socket.create_connection(("127.0.0.1", port))   # connects, never says hello
        self.addCleanup(stalled.close)
        declined = socket.create_connection(("127.0.0.1", port))
        declined.sendall(b"GET / HTTP/1.1\r\n\r\n")                # plain http to the https port
        declined.close()
        trusting = ssl.create_default_context(cafile=str(cert))   # what a phone does after "continue"
        with urlopen(f"https://127.0.0.1:{port}/", context=trusting, timeout=10) as response:
            self.assertEqual(response.read(), b"<p>scan</p>")


if __name__ == "__main__":
    unittest.main()
