"""
Scan barcodes with a phone's camera (or this computer's webcam) to check products against
their packages, instead of typing the digits into lookup_barcode.py.

Usage (after building the data with food_data.py):
    python -I Food_Data/scan_barcodes.py

It prints the addresses to open:
  - On a phone on the same Wi-Fi: https://<this computer's address>:8443. Phones allow the
    camera only on https pages, so the first run makes a certificate for this computer with
    openssl (which comes with Git for Windows). The phone doesn't know that certificate and
    warns about it ("Your connection is not private" or similar): continue to the page anyway.
    Windows may ask whether Python may accept connections from the network: allow it.
  - On this computer, for its webcam: http://localhost:8000.

The page shows what lookup_barcode.py would print, for comparing with the package. Each
lookup and your verdict on it (it matches the package, or what the package says instead)
are added to Food_Data/scans/scans.jsonl, which is git-ignored, like the certificate.
Stop with Ctrl+C.
"""

import argparse
import datetime
import http.server
import ipaddress
import json
import shutil
import socket
import ssl
import subprocess
import sys
import threading
from pathlib import Path
from urllib.parse import parse_qs, urlparse

sys.path.insert(0, str(Path(__file__).resolve().parent))
import lookup_barcode as lb  # noqa: E402

HERE = Path(__file__).resolve().parent
PAGE = HERE / "scan_barcodes.html"
FILES = HERE / "scans"   # git-ignored: the certificate, its key and the log
GIT_OPENSSL = [Path(r"C:\Program Files\Git\mingw64\bin\openssl.exe"),
               Path(r"C:\Program Files\Git\usr\bin\openssl.exe")]
MAX_CODE = 40
MAX_NOTE = 2000


def summary(report):
    """The first two lines of a report, on one line: the code, and the product or why there's none."""
    return " ".join(line.strip() for line in report.splitlines()[:2])[:150]


def make_handler(lookup, log_path, page=PAGE, echo=print):
    """A request handler for the scanning page, lookups and verdicts; `echo` reports each one."""
    lock = threading.Lock()

    def record(event):
        event = {"time": datetime.datetime.now().isoformat(timespec="seconds"), **event}
        with lock, open(log_path, "a", encoding="utf-8") as log:
            log.write(json.dumps(event, ensure_ascii=False) + "\n")

    class Handler(http.server.BaseHTTPRequestHandler):
        timeout = 60   # seconds, so a phone that stops mid-request doesn't hold a thread

        def do_GET(self):
            url = urlparse(self.path)
            if url.path == "/":
                self.reply(200, page.read_bytes(), "text/html; charset=utf-8")
            elif url.path == "/lookup":
                query = parse_qs(url.query)
                code = query.get("code", [""])[0].strip()[:MAX_CODE]
                source = "camera" if query.get("source") == ["camera"] else "typed"
                report = lb.report(lookup, code)
                record({"event": "lookup", "code": code, "source": source, "report": report})
                echo(f"{source}: {summary(report)}")
                self.reply(200, json.dumps({"code": code, "report": report}).encode(), "application/json")
            else:
                self.reply(404, b"Not found", "text/plain")

        def do_POST(self):
            if urlparse(self.path).path != "/verdict":
                return self.reply(404, b"Not found", "text/plain")
            try:
                length = max(0, min(int(self.headers.get("Content-Length") or 0), 10_000))
                body = json.loads(self.rfile.read(length))
                verdict, code = body["verdict"], str(body["code"])[:MAX_CODE]
                note = str(body.get("note") or "")[:MAX_NOTE]
            except (ValueError, KeyError, TypeError, AttributeError):
                return self.reply(400, b"Not a verdict", "text/plain")
            if verdict not in ("matches", "differs"):
                return self.reply(400, b"Not a verdict", "text/plain")
            record({"event": "verdict", "code": code, "verdict": verdict, "note": note})
            echo(f"  {code}: " + ("matches the package" if verdict == "matches" else f"the package says: {note}"))
            self.reply(204, b"", "text/plain")

        def reply(self, status, body, content_type):
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, format, *args):   # lookups and verdicts are echoed instead
            pass

    return Handler


class Server(http.server.ThreadingHTTPServer):
    allow_reuse_address = sys.platform != "win32"   # on Windows it would let two servers share a port


class PhoneServer(Server):
    """
    https, for phones. The TLS handshake runs in each connection's own thread, so a browser
    that stops at the certificate warning can't hold up the others.
    """

    def __init__(self, address, handler, context):
        super().__init__(address, handler)
        self.context = context

    def finish_request(self, request, client_address):
        request.settimeout(30)
        try:
            secure = self.context.wrap_socket(request, server_side=True)
        except OSError:   # includes ssl.SSLError, e.g. when the warning wasn't accepted yet
            return
        try:
            super().finish_request(secure, client_address)
        finally:
            self.shutdown_request(secure)


def local_addresses():
    """This computer's private IPv4 addresses, home-network ones (192.168.x.x) first."""
    try:
        infos = socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET)
    except OSError:
        infos = []
    found = {ipaddress.ip_address(info[4][0]) for info in infos}
    found = [a for a in found if a.is_private and not (a.is_loopback or a.is_link_local)]
    return [str(a) for a in sorted(found, key=lambda a: (not str(a).startswith("192.168."), a))]


def certificate(addresses, folder=FILES):
    """(certificate, key) for https: a self-signed certificate for this computer, made once with openssl."""
    cert, key = folder / "cert.pem", folder / "key.pem"
    if cert.exists() and key.exists():
        return cert, key
    openssl = shutil.which("openssl") or next((str(p) for p in GIT_OPENSSL if p.exists()), None)
    if openssl is None:
        sys.exit("Phones need an https page for the camera, and making its certificate needs openssl, "
                 "which comes with Git for Windows. Without it, use this computer's webcam:\n"
                 "    python -I Food_Data/scan_barcodes.py --webcam-only")
    folder.mkdir(parents=True, exist_ok=True)
    names = ",".join(["DNS:localhost", "IP:127.0.0.1"] + [f"IP:{a}" for a in addresses])
    try:
        subprocess.run([openssl, "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "365",
                        "-subj", "/CN=Keto barcode scanner", "-addext", f"subjectAltName={names}",
                        "-keyout", str(key), "-out", str(cert)], check=True, capture_output=True)
    except subprocess.CalledProcessError as error:
        sys.exit(f"openssl couldn't make the certificate:\n{error.stderr.decode(errors='replace')}")
    return cert, key


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--phone-port", type=int, default=8443, help="https port for phones (default 8443)")
    parser.add_argument("--webcam-port", type=int, default=8000,
                        help="http port for this computer's webcam (default 8000)")
    parser.add_argument("--webcam-only", action="store_true",
                        help="serve only this computer (no https, so no certificate)")
    args = parser.parse_args(argv)
    sys.stdout.reconfigure(line_buffering=True)   # show each lookup at once, even when output goes to a file

    lookup = lb.Lookup()
    FILES.mkdir(exist_ok=True)
    log = FILES / "scans.jsonl"
    handler = make_handler(lookup, log)
    addresses = []
    try:
        servers = [Server(("127.0.0.1", args.webcam_port), handler)]
        if not args.webcam_only:
            addresses = local_addresses()
            context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
            context.load_cert_chain(*certificate(addresses))
            servers.append(PhoneServer(("0.0.0.0", args.phone_port), handler, context))
    except OSError as error:
        sys.exit(f"Couldn't start: {error}. If a port is in use, choose another with --phone-port "
                 f"or --webcam-port.")

    print(f"USDA data from {lookup.meta['sources']['branded']} "
          f"({lookup.meta['barcodes']['products']:,} products)\n")
    print(f"This computer's webcam:  http://localhost:{args.webcam_port}")
    if not args.webcam_only:
        for address in addresses or ["<this computer's address>"]:
            print(f"Phone on the same Wi-Fi: https://{address}:{args.phone_port}")
        print("  (Continue past the warning about the certificate: it was made on this computer.)")
    print(f"\nLookups and verdicts go to {log}. Stop with Ctrl+C.\n")

    for server in servers[1:]:
        threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        servers[0].serve_forever()
    except KeyboardInterrupt:
        print("Stopped.")
    finally:
        for server in servers:
            server.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
