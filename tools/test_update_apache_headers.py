#!/usr/bin/env python3
# Snapvere by Brendigo
"""Exercise the actual Apache update-site headers, not PHP's development server."""
import json
from pathlib import Path
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request
import zipfile

NAMES = ("Snapvere-Setup.exe", "Snapvere-Setup.msi", "Snapvere-Portable.exe",
         "Snapvere-Update.exe", "Snapvere-Linux-amd64.deb", "Snapvere-Linux-x86_64.AppImage")
MODULES = ("mpm_event", "authz_core", "headers", "mime", "rewrite", "env", "filter", "deflate", "dir")


def main(archive):
    apache = shutil.which("apache2")
    if not apache:
        raise RuntimeError("Apache is required for real update-header acceptance")
    with tempfile.TemporaryDirectory() as work:
        root = Path(work)
        root.chmod(0o755)
        site = root / "site"
        site.mkdir(mode=0o755)
        with zipfile.ZipFile(archive) as source:
            (site / ".htaccess").write_bytes(source.read(".htaccess"))
            inventory = json.loads(source.read("release-assets.json"))
        version = inventory["version"]
        release = site / "releases" / ("v" + version)
        release.mkdir(parents=True)
        # Header behavior is independent of package size. Never execute fixtures.
        payload = b"Snapvere HTTP header fixture\n" * 2048
        for name in NAMES:
            (release / name).write_bytes(payload)
        (release / "unrelated.exe").write_bytes(payload)
        (site / "release-assets.json").write_text(json.dumps(inventory), encoding="utf-8")
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
        config = root / "httpd.conf"
        modules = "\n".join(f"LoadModule {name}_module /usr/lib/apache2/modules/mod_{name}.so"
                            for name in MODULES)
        config.write_text(f'''ServerRoot "{root}"
ServerName localhost
Listen 127.0.0.1:{port}
PidFile "{root / "httpd.pid"}"
ErrorLog "{root / "error.log"}"
{modules}
User www-data
Group www-data
TypesConfig /etc/mime.types
DocumentRoot "{site}"
<Directory "{site}">
    AllowOverride All
    Require all granted
    Options -Indexes
    AddOutputFilterByType DEFLATE application/octet-stream
</Directory>
''', encoding="utf-8")
        subprocess.run([apache, "-f", str(config), "-t"], check=True)
        process = subprocess.Popen([apache, "-f", str(config), "-DFOREGROUND"],
                                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                                   start_new_session=True)
        base = f"http://127.0.0.1:{port}"
        try:
            for _ in range(50):
                try:
                    with urllib.request.urlopen(base + "/release-assets.json", timeout=1) as response:
                        assert response.headers["Access-Control-Allow-Origin"] == "*"
                    break
                except OSError:
                    if process.poll() is not None:
                        raise RuntimeError("Apache fixture exited")
                    time.sleep(0.1)
            else:
                raise RuntimeError("Apache fixture unavailable")
            for name in NAMES:
                request = urllib.request.Request(
                    f"{base}/releases/v{version}/{name}",
                    headers={"Origin": "http://tauri.localhost", "Accept-Encoding": "gzip"})
                with urllib.request.urlopen(request, timeout=5) as response:
                    assert response.status == 200
                    assert response.headers["Access-Control-Allow-Origin"] == "*"
                    assert response.headers["Content-Type"] == "application/octet-stream"
                    assert response.headers["Content-Length"] == str(len(payload))
                    assert response.headers.get("Content-Encoding") is None
                    assert response.read() == payload
            with urllib.request.urlopen(f"{base}/releases/v{version}/unrelated.exe", timeout=5) as response:
                assert response.headers.get("Access-Control-Allow-Origin") is None
        finally:
            process.terminate()
            process.wait(timeout=10)
    print("Apache verified exact release asset CORS, content type and uncompressed bytes")


if __name__ == "__main__":
    main(Path(sys.argv[1]).resolve(strict=True))
