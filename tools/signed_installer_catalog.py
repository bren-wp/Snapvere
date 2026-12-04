#!/usr/bin/env python3
# Snapvere by Brendigo
"""Sign and verify a distinct, full Windows installer catalog; never a delta."""
import argparse
import hashlib
import json
import os
import re
import tempfile
from pathlib import Path
from signed_delta import openssl, public_der

DOMAIN = b"Snapvere signed catalog v1\n"
PRODUCT = "snapvere-installed-upgrade-v1"
NAME = "Snapvere-Update.exe"
MINIMUM = "1.0.2"
DER_PREFIX = bytes.fromhex("302a300506032b6570032100")
MAX_BYTES = 512 * 1024 * 1024


def version(value):
    if not isinstance(value, str) or not re.fullmatch(r"(?:0|[1-9][0-9]{0,5})\.(?:0|[1-9][0-9]{0,5})\.(?:0|[1-9][0-9]{0,5})", value):
        raise ValueError("Invalid installer version")
    return tuple(map(int, value.split(".")))


def pinned_der(public_hex, pin):
    if not re.fullmatch(r"[a-f0-9]{64}", public_hex or "") or not re.fullmatch(r"[a-f0-9]{64}", pin or ""):
        raise ValueError("Independently configured production update key and pin are required")
    der = DER_PREFIX + bytes.fromhex(public_hex)
    if hashlib.sha256(der).hexdigest() != pin:
        raise ValueError("Installer public key does not match pin")
    return der


def describe(path):
    path = Path(path)
    if path.name != NAME or path.is_symlink() or not path.is_file():
        raise ValueError("Expected the dedicated update executable")
    with path.open("rb") as source:
        before = os.fstat(source.fileno())
        if not 1000000 <= before.st_size <= MAX_BYTES or source.read(2) != b"MZ":
            raise ValueError("Invalid installer size or PE header")
        source.seek(0)
        digest = hashlib.file_digest(source, "sha256").hexdigest()
        after = os.fstat(source.fileno())
        if (before.st_size, before.st_mtime_ns, before.st_ino) != (after.st_size, after.st_mtime_ns, after.st_ino):
            raise ValueError("Installer changed while hashing")
    return {"name": NAME, "kind": "installer", "from": MINIMUM,
            "size": before.st_size, "sha256": digest}


def verify(envelope, artifact, expected_version, public_hex, pin):
    der = pinned_der(public_hex, pin)
    if not isinstance(envelope, dict) or set(envelope) != {"signed", "signature"}:
        raise ValueError("Expected signed installer envelope")
    raw, sig = envelope["signed"], envelope["signature"]
    if not isinstance(raw, str) or len(raw.encode("utf-8")) > 4096 or not isinstance(sig, str) or not re.fullmatch(r"[a-f0-9]{128}", sig):
        raise ValueError("Invalid installer envelope")
    data = json.loads(raw)
    expected = {"product": PRODUCT, "channel": "stable", "version": expected_version,
                "notes": "A verified Snapvere update is available.", "packages": [describe(artifact)]}
    if version(expected_version) <= version(MINIMUM) or data != expected:
        raise ValueError("Installer catalog does not match the published artifact and version")
    with tempfile.TemporaryDirectory(prefix="snapvere-catalog-verify-") as work:
        root = Path(work)
        (root / "key.der").write_bytes(der)
        (root / "message").write_bytes(DOMAIN + raw.encode("utf-8"))
        (root / "signature").write_bytes(bytes.fromhex(sig))
        openssl("pkeyutl", "-verify", "-rawin", "-pubin", "-keyform", "DER", "-inkey", root / "key.der",
                "-in", root / "message", "-sigfile", root / "signature")
    return data


def sign(artifact, expected_version, private_key, public_hex, pin):
    der = pinned_der(public_hex, pin)
    if public_der(private_key, private=True) != der or version(expected_version) <= version(MINIMUM):
        raise ValueError("Signing key or target version mismatch")
    data = {"product": PRODUCT, "channel": "stable", "version": expected_version,
            "notes": "A verified Snapvere update is available.", "packages": [describe(artifact)]}
    raw = json.dumps(data, sort_keys=True, separators=(",", ":"), ensure_ascii=True)
    with tempfile.TemporaryDirectory(prefix="snapvere-catalog-sign-") as work:
        message = Path(work) / "message"
        message.write_bytes(DOMAIN + raw.encode("ascii"))
        sig = openssl("pkeyutl", "-sign", "-rawin", "-inkey", private_key, "-in", message)
    envelope = {"signed": raw, "signature": sig.hex()}
    verify(envelope, artifact, expected_version, public_hex, pin)
    return envelope


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--artifact", type=Path, required=True)
    parser.add_argument("--version", required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    # Release secret is read once in this isolated signing step, never printed.
    secret = os.environ.pop("SNAPVERE_UPDATE_SIGNING_KEY_PEM", "")
    public_hex = os.environ.get("SNAPVERE_UPDATE_PUBLIC_KEY_HEX", "")
    pin = os.environ.get("SNAPVERE_UPDATE_KEY_PIN", "")
    if not secret or len(secret) > 16384:
        raise ValueError("Production installer signing secret is not configured")
    with tempfile.TemporaryDirectory(prefix="snapvere-private-sign-") as work:
        key = Path(work) / "key.pem"
        with key.open("x", encoding="ascii") as output:
            output.write(secret)
        os.chmod(key, 0o600)
        envelope = sign(args.artifact, args.version, key, public_hex, pin)
    with args.out.open("x", encoding="ascii") as output:
        json.dump(envelope, output, separators=(",", ":"))
        output.write("\n")
    print("Signed, independently verified installer catalog generated")


if __name__ == "__main__":
    main()
