# Snapvere by Brendigo
"""Isolated CLI recovery acceptance; never reads production credentials."""
import hashlib
import hmac
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / "deploy/snpv.re"
CLI = ["php", str(ROOT / "cloud/email_identity.php")]
ACCOUNT = "a" * 32
OTHER = "b" * 32
OLD = "old@example.invalid"
NEW = "new@example.invalid"


def record(path, value):
    path.write_text(json.dumps(value), encoding="utf-8")
    path.chmod(0o600)


def run(root, command, status=0):
    env = dict(os.environ, SNAPVERE_CLOUD_STORAGE=str(root))
    result = subprocess.run(CLI + [command], env=env, text=True, capture_output=True, timeout=30)
    assert result.returncode == status, (command, result.returncode, result.stderr)
    return json.loads(result.stdout)


with tempfile.TemporaryDirectory(prefix="snapvere-identity-") as temp:
    root = Path(temp)
    account = root / ("account-" + ACCOUNT)
    account.mkdir(mode=0o700)
    access = account / "access.json"
    password_hash = subprocess.check_output(["php", "-r", 'echo password_hash("fixture password only", PASSWORD_DEFAULT);'], text=True)
    state = {"hash": "c" * 64, "quota": 1024, "expires": 0, "suspended": False,
             "identity": {"email": OLD, "passwordHash": password_hash, "verifiedAt": 1},
             "displayName": "Test", "registrationConsent": {"version": "test", "digest": "d" * 64, "acceptedAt": 1}}
    record(access, state)
    assert run(root, "preflight")["verifiedAccounts"] == 1
    assert run(root, "migrate")["verifiedAccounts"] == 1
    assert run(root, "verify")["consistent"]
    index = root / "email-index-v1"
    key = bytes.fromhex(json.loads((index / "key.json").read_text())["key"])
    def name(email):
        return "email-" + hmac.new(key, ("email:" + email.lower()).encode(), hashlib.sha256).hexdigest() + ".json"
    old, new = index / name(OLD), index / name(NEW)
    journal = index / ("email-change-" + ACCOUNT + ".json")
    transition = {"old": old.name, "new": new.name}
    def reconcile(expected, status=0):
        before = access.read_bytes()
        assert run(root, "reconcile-changes", status) == expected
        assert access.read_bytes() == before
    ok = {"reconciled": 1, "unresolved": 0}
    refused = {"reconciled": 0, "unresolved": 1}
    # Journal persisted before reservation.
    record(journal, transition)
    assert run(root, "verify", 2)["pendingEmailChanges"] == 1
    reconcile(ok)
    assert old.exists() and not new.exists() and not journal.exists()
    # Reservation persisted before account publication: roll back only the claim.
    record(journal, transition)
    record(new, {"account": ACCOUNT})
    reconcile(ok)
    assert old.exists() and not new.exists() and not journal.exists()
    # A foreign claim or conflict must never be removed.
    for foreign in ({"account": OTHER}, {"conflict": True}):
        record(journal, transition)
        record(new, foreign)
        original = new.read_bytes()
        reconcile(refused, 2)
        assert journal.exists() and new.read_bytes() == original
        journal.unlink()
        new.unlink()
    # Invalid journal paths cannot escape the private index.
    record(journal, {"old": old.name, "new": "../account-" + ACCOUNT + "/access.json"})
    reconcile(refused, 2)
    assert journal.exists()
    journal.unlink()
    # Account publication persisted before old-claim cleanup.
    record(journal, transition)
    record(new, {"account": ACCOUNT})
    state["identity"]["email"] = NEW
    record(access, state)
    assert run(root, "verify", 2)["orphanRecords"] == 1
    reconcile(ok)
    assert new.exists() and not old.exists() and not journal.exists()
    # Reconciliation is idempotent and verifier confirms the final index.
    reconcile({"reconciled": 0, "unresolved": 0})
    assert run(root, "verify")["consistent"]
print("Email identity CLI: migration, pre/post-commit recovery, foreign/conflict/path refusal and idempotence PASS")
