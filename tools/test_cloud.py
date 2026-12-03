#!/usr/bin/env python3
# Snapvere by Brendigo
"""Isolated real PHP Cloud lifecycle; no production requests or credentials."""
import base64
import hashlib
import json
import os
from pathlib import Path
import socket
import subprocess
import tempfile
import time
from urllib.request import Request, urlopen
from urllib.error import HTTPError

ROOT = Path(__file__).resolve().parents[1] / "deploy/snpv.re"
PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0yQAAAAASUVORK5CYII=")
with tempfile.TemporaryDirectory() as directory:
    storage = Path(directory) / "private"
    storage.mkdir(mode=0o700)
    env = dict(os.environ, SNAPVERE_CLOUD_STORAGE=str(storage), SNAPVERE_CLOUD_TEST_HTTP="1")
    env.pop("DOCUMENT_ROOT", None)
    def account(quota):
        return subprocess.check_output(["php", str(ROOT/"cloud/provision.php"), str(quota)], env=env, text=True).strip()
    first, second = account(1024), account(1024)
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    server = subprocess.Popen(["php", "-S", f"127.0.0.1:{port}", "-t", str(ROOT)], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        def call(action, method="GET", token=None, data=None, id=None, expected=200, name="capture.png"):
            url = f"http://127.0.0.1:{port}/cloud/api.php?action={action}" + (f"&id={id}" if id else "")
            headers = {}
            if token: headers["Authorization"] = "Bearer " + token
            if data is not None: headers["X-File-Name"] = name
            try:
                response = urlopen(Request(url, data=data, method=method, headers=headers), timeout=5)
            except HTTPError as error:
                response = error
            with response:
                assert response.code == expected, (action, response.code, expected)
                return response.read()
        for attempt in range(50):
            try:
                call("list", expected=401)
                break
            except OSError:
                time.sleep(0.1)
        else:
            raise RuntimeError("PHP server unavailable")
        assert json.loads(call("list", token=first))["files"] == []
        item = json.loads(call("upload", "PUT", first, PNG, expected=201))
        assert item["sha256"] == hashlib.sha256(PNG).hexdigest()
        assert json.loads(call("list", token=first))["used"] == len(PNG)
        assert call("download", token=first, id=item["id"]) == PNG
        blob, = storage.glob("account-*/" + item["id"] + ".blob")
        corrupt = PNG[:-1] + bytes([PNG[-1] ^ 1])
        blob.write_bytes(corrupt)
        failure = json.loads(call("download", token=first, id=item["id"], expected=409))
        assert failure["error"] == "Stored media integrity check failed"
        assert blob.read_bytes() == corrupt
        blob.write_bytes(PNG)
        assert call("download", token=first, id=item["id"]) == PNG
        call("download", token=second, id=item["id"], expected=404)
        call("delete", "DELETE", second, id=item["id"], expected=404)
        call("upload", "PUT", first, b"x"*2048, expected=507)
        call("upload", "PUT", first, b"not media", expected=415)
        call("delete", "DELETE", first, id=item["id"])
        assert json.loads(call("list", token=first))["used"] == 0
        call("download", token=first, id=item["id"], expected=404)
        assert json.loads(call("list", token=second))["files"] == []
    finally:
        server.terminate()
        server.wait(timeout=5)
print("Cloud lifecycle: authenticated upload/list/download/delete, quotas, same-size corruption rejection and account isolation PASS")
