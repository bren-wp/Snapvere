#!/usr/bin/env python3
# Snapvere by Brendigo
"""Check the first-party PHP Cloud entrypoint graph and attached browser scripts.

Static file reachability is not proof of function usage or runtime acceptance.
CLI entrypoints are deliberately separate from public HTTP entrypoints.
"""
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
CLOUD = ROOT / "deploy/snpv.re/cloud"
HTTP = {"index.php", "api.php", "admin.php", "shared.php", "stripe-webhook.php",
        "register.php", "forgot.php"}
CLI = {"manage.php", "provision.php"}
INCLUDE = re.compile(r"""\b(?:require|include)(?:_once)?\s+__DIR__\s*\.\s*['"]/([a-z0-9_-]+\.php)['"]\s*;""")
SCRIPT = re.compile(r"""<script\b[^>]*\bsrc\s*=\s*['"]([a-z0-9_-]+\.m?js)['"]""", re.I)


def check(cloud):
    php = {p.name: p.read_text(encoding="utf-8") for p in cloud.glob("*.php")}
    scripts = {p.name for p in cloud.iterdir() if p.suffix in {".js", ".mjs"}}
    assert HTTP | CLI <= php.keys(), "Cloud entrypoint missing"

    # Every private library and operator-only script must remain denied to HTTP.
    htaccess = (cloud / ".htaccess").read_text(encoding="utf-8")
    denied = re.search(r'<FilesMatch "([^"]+)">\s*Require all denied\s*</FilesMatch>', htaccess)
    assert denied, "Missing Cloud private-file HTTP boundary"
    rule = re.compile(denied.group(1))
    for name in php:
        assert bool(rule.fullmatch(name)) == (name not in HTTP), (
            f"Cloud HTTP entrypoint classification changed: {name}"
        )
    for name in CLI:
        assert re.search(r"""PHP_SAPI\s*!==\s*['"]cli['"]""", php[name]), (
            f"Missing CLI-only guard: {name}"
        )

    reachable = set()
    pending = list(HTTP | CLI)
    while pending:
        name = pending.pop()
        if name in reachable:
            continue
        assert name in php, f"Missing included PHP module: {name}"
        reachable.add(name)
        pending.extend(INCLUDE.findall(php[name]))
    assert reachable == php.keys(), f"Unclassified PHP modules: {sorted(php.keys() - reachable)}"

    attached = {script for name in HTTP for script in SCRIPT.findall(php[name])}
    assert attached == scripts, (
        f"Cloud script references differ: missing={sorted(attached - scripts)}, "
        f"unattached={sorted(scripts - attached)}"
    )
    return len(reachable), len(attached)


if __name__ == "__main__":
    modules, scripts = check(CLOUD)
    print(f"Cloud entrypoint graph OK: {modules} PHP modules, {scripts} attached browser scripts")
