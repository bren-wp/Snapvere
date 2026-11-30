#!/usr/bin/env python3
# Snapvere by Brendigo
"""Fixed-origin production acceptance; empty legacy POSTs must be rejected. No media upload."""
import argparse
import json
import re
import secrets
import sys
import urllib.error
import urllib.request

BASE = "https://snpv.re"
SHARES = "/api/v1/shares"
LINKS = "/api/v1/links"
ORIGIN = "http://tauri.localhost"
TOKEN = re.compile(r"[A-Za-z0-9_-]{43}")


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


OPENER = urllib.request.build_opener(NoRedirect())


def require(condition, label):
    if not condition:
        raise RuntimeError(label)


def request(label, path, status, *, method="GET", headers=None, data=None, limit=4096):
    require(path.startswith("/") and not path.startswith("//") and not any(
        c in path for c in "?#\r\n"
    ), "Invalid probe route")
    req = urllib.request.Request(BASE + path, method=method, data=data,
                                 headers=headers or {})
    try:
        try:
            response = OPENER.open(req, timeout=20)
        except urllib.error.HTTPError as error:
            response = error
        with response:
            require(response.status == status, f"{label}: unexpected HTTP {response.status}")
            require(response.geturl() == BASE + path, f"{label}: unexpected redirect")
            body = response.read(limit + 1)
            require(len(body) <= limit, f"{label}: oversized response")
            return response.headers, body
    except RuntimeError:
        raise
    except Exception:
        # Never log bearer credentials, URLs with capabilities, response
        # bodies or exception details that may contain private paths.
        raise RuntimeError(f"{label}: HTTPS request failed") from None


def read_json(label, headers, body):
    require(headers.get_content_type() == "application/json", f"{label}: expected JSON")
    try:
        value = json.loads(body)
    except (ValueError, UnicodeError):
        raise RuntimeError(f"{label}: invalid JSON") from None
    require(isinstance(value, dict), f"{label}: expected object")
    return value


def readonly():
    headers, body = request("Home", "/", 200, limit=262144)
    require(b'id="open-link"' in body and b'id="shorten-link"' in body,
            "Home: viewer or shortener is missing")
    require("no-store" in headers.get("Cache-Control", "").lower(),
            "Home: no-store header missing")
    require(headers.get("Referrer-Policy") == "no-referrer", "Home: referrer policy missing")
    headers, direct = request("Direct page", "/direct", 200, limit=262144)
    require(b'id="source"' in direct and b'id="answer"' in direct and
            b'id="save"' in direct, "Direct transfer controls missing")
    require("no-store" in headers.get("Cache-Control", "").lower(), "Direct page: no-store missing")
    _, module = request("Direct protocol", "/direct.mjs", 200, limit=65536)
    require(b"RTCPeerConnection" in module and b"showSaveFilePicker" in module,
            "Direct protocol missing")
    for route in ("/grant", "", "/resume/begin", "/resume/chunk", "/resume/finish"):
        request("Hosted media creation disabled", SHARES+route, 410, method="POST",
                headers={"Origin": ORIGIN}, data=b"")
    request("Volatile signaling available", "/api/v1/direct-signal", 404, method="POST", headers={"Origin": BASE,"Content-Type":"application/json"}, data=json.dumps({"action":"offer","room":secrets.token_hex(32)}).encode())
    request("Unknown media", SHARES + "/" + secrets.token_urlsafe(32), 404)
    request("Private maintenance route", "/maintenance.php", 404)
    print("PASS: public viewer, direct-transfer assets, disabled hosted uploads, private maintenance")


def receipt(value, kind):
    url = value.get("url")
    secret = value.get("revocation")
    pattern = r"https://snpv\.re/" + (r"l/(?:[A-Za-z0-9_-]{22}|[A-Za-z0-9_-]{43})"
                                      if kind == "short" else TOKEN.pattern)
    require(isinstance(url, str) and re.fullmatch(pattern, url) is not None
            and isinstance(secret, str) and TOKEN.fullmatch(secret) is not None
            and type(value.get("expiresAt")) is int, "Invalid publication receipt")
    return url.rsplit("/", 1)[1], secret


def exercise_short():
    destination = "https://snapvere.com/"
    saved = None
    revoked = False
    try:
        saved = receipt(read_json("Shorten", *request("Shorten", LINKS, 201, method="POST",
                        headers={"Origin": BASE, "Content-Type": "application/json"},
                        data=json.dumps({"url": destination, "ttl": 3600}).encode())), "short")
        token, secret = saved
        require(len(token) == 22, "Shorten: outdated identifier format")
        request("Short viewer", "/l/"+token, 200, limit=262144)
        meta = read_json("Short destination", *request("Short destination", LINKS+"/"+token, 200))
        require(meta.get("destination") == destination, "Short destination mismatch")
        request("Short revoke", LINKS+"/"+token, 204, method="DELETE",
                headers={"Authorization": "Bearer "+secret, "Origin": BASE})
        revoked = True
        request("Revoked short link", LINKS+"/"+token, 404)
        print("PASS: disposable short URL, destination preview, revoke")
    finally:
        if saved is not None and not revoked:
            try:
                request("Cleanup short revoke", LINKS+"/"+saved[0], 204, method="DELETE",
                        headers={"Authorization": "Bearer "+saved[1], "Origin": BASE})
            except RuntimeError:
                print("WARNING: disposable short link cleanup unconfirmed", file=sys.stderr)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--exercise", action="store_true", help="Create and revoke one disposable short URL (no media upload)")
    args = parser.parse_args()
    try:
        readonly()
        if args.exercise:
            exercise_short()
    except RuntimeError as error:
        print("FAIL:", error, file=sys.stderr)
        sys.exit(1)
