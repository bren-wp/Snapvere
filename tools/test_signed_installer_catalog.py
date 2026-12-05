#!/usr/bin/env python3
# Snapvere by Brendigo
"""Temporary-key acceptance; never creates a production signing key or installer."""
import hashlib
import json
import os
import sys
import subprocess
import tempfile
from pathlib import Path
from signed_delta import openssl, public_der
from signed_installer_catalog import sign, verify
from prepare_update_site import prepare_installer

with tempfile.TemporaryDirectory(prefix="snapvere-installer-fixture-") as work:
    root = Path(work)
    private = root / "temporary-key.pem"
    openssl("genpkey", "-algorithm", "Ed25519", "-out", private)
    der = public_der(private, private=True)
    key, pin = der[-32:].hex(), hashlib.sha256(der).hexdigest()
    # Invoke the actual release CLI with temporary credentials only.
    config = dict(os.environ, SNAPVERE_UPDATE_SIGNING_KEY_PEM=private.read_text(),
                  SNAPVERE_UPDATE_PUBLIC_KEY_HEX=key, SNAPVERE_UPDATE_KEY_PIN=pin)
    cli = [sys.executable, str(Path(__file__).with_name("signed_installer_catalog.py")), "--check-config"]
    cases = [
        ({}, True),
        ({"SNAPVERE_UPDATE_SIGNING_KEY_PEM": ""}, False),
        ({"SNAPVERE_UPDATE_PUBLIC_KEY_HEX": ""}, False),
        ({"SNAPVERE_UPDATE_KEY_PIN": ""}, False),
        ({"SNAPVERE_UPDATE_KEY_PIN": "0"*64}, False),
        ({"SNAPVERE_UPDATE_SIGNING_KEY_PEM": "invalid PEM"}, False),
    ]
    other = root / "other-key.pem"
    openssl("genpkey", "-algorithm", "Ed25519", "-out", other)
    cases.append(({"SNAPVERE_UPDATE_SIGNING_KEY_PEM": other.read_text()}, False))
    for override, success in cases:
        result = subprocess.run(cli, env={**config, **override}, capture_output=True, text=True)
        assert (result.returncode == 0) == success, "Signing configuration acceptance mismatch"
        assert "PRIVATE KEY" not in result.stdout + result.stderr, "Signing material exposed"
    print("Production signing preflight: 7/7 cases passed (temporary keys only)")
    artifact = root / "Snapvere-Update.exe"
    artifact.write_bytes(b"MZ" + b"x" * 1000000)
    envelope = sign(artifact, "1.0.10", private, key, pin)
    data = verify(envelope, artifact, "1.0.10", key, pin)
    assert data["packages"][0]["kind"] == "installer"
    out = root / "web"
    prepare_installer(envelope, artifact, "1.0.10", out, key, pin)
    subprocess.run(["php", "-r", """
require $argv[1];
$d=update_catalog($argv[2]);
if (!$d || $d['product']!=='snapvere-installed-upgrade-v1') exit(1);
$p=update_entry($d,'1.0.10','1.0.2','Snapvere-Update.exe');
if (!$p || !update_present($d,$p)) exit(2);
if (update_entry($d,'1.0.10','1.0.2','Snapvere-Setup.exe')) exit(3);
""", str(out/"catalog.php"), str(out/"stable.json")], check=True)
    assert (out/"patches/1.0.10/1.0.2/Snapvere-Update.exe").read_bytes() == artifact.read_bytes()
    for bad, bad_pin in [(data,pin), ({**envelope,"signature":"0"*128},pin),
                         (envelope,"0"*64)]:
        try:
            verify(bad, artifact, "1.0.10", key, bad_pin)
        except ValueError:
            pass
        else:
            raise AssertionError("Invalid installer catalog admitted")
    artifact.write_bytes(b"MZ" + b"y" * 1000000)
    try:
        verify(envelope, artifact, "1.0.10", key, pin)
    except ValueError:
        pass
    else:
        raise AssertionError("Modified installer admitted")
print("Signed installer catalog, pinned key, verified deployment and tamper rejection passed")
