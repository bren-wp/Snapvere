#!/usr/bin/env python3
# Snapvere by Brendigo
"""Isolated real PHP Cloud lifecycle; no production requests or credentials."""
import base64
import hashlib
import hmac
import struct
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
    env["SNAPVERE_CLOUD_MAIL_FROM"]="no-reply@example.invalid"
    env["SNAPVERE_CLOUD_TEST_MAIL"]="1"
    env["SNAPVERE_CLOUD_MFA_KEY"]="8f"*32
    env["SNAPVERE_CLOUD_PUBLIC_REGISTRATION"]="1"
    env["SNAPVERE_CLOUD_REGISTRATION_QUOTA"]="8192"
    env["SNAPVERE_CLOUD_POLICY_VERSION"]="isolated-test-policy-v1"
    admin_secret = "a" * 64
    env["SNAPVERE_CLOUD_ADMIN_TOKEN_HASH"] = hashlib.sha256(admin_secret.encode()).hexdigest()
    operator_keys = {"admin":admin_secret,"viewer":"1"*64,"support":"2"*64,"billing":"3"*64}
    env["SNAPVERE_CLOUD_OPERATORS_JSON"] = json.dumps({
        name:{"hash":hashlib.sha256(key.encode()).hexdigest(),"role":name}
        for name,key in operator_keys.items()
    })
    for key in list(env):
        if key.startswith("SNAPVERE_STRIPE_"): env.pop(key)
    # Provider-mode mismatch must never authorize new writes; no Stripe requests.
    mode_test = """require $argv[1]; $s=['expires'=>0,'billing'=>['paid'=>true,'live'=>false]];
    putenv('SNAPVERE_STRIPE_MODE=test'); if (!cloud_upload_allowed($s)) exit(1);
    putenv('SNAPVERE_STRIPE_MODE=live'); if (cloud_upload_allowed($s)) exit(2);
    putenv('SNAPVERE_STRIPE_MODE'); if (cloud_upload_allowed($s)) exit(3);
    if (!cloud_upload_allowed(['expires'=>0])) exit(4);"""
    subprocess.check_call(["php", "-r", mode_test, str(ROOT/"cloud/accounts.php")], env=env)
    def account(quota, *args):
        return subprocess.check_output(["php", str(ROOT/"cloud/provision.php"), str(quota), *args], env=env, text=True).strip()
    first, second = account(1024), account(1024)
    invitation = account(1024, "--invite")
    expired = account(1024, "--invite")
    record = storage / ("token-" + hashlib.sha256(expired.encode()).hexdigest() + ".json")
    expired_record = json.loads(record.read_text())
    expired_record["expires"] = 1
    record.write_text(json.dumps(expired_record))
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    server = subprocess.Popen(["php", "-S", f"127.0.0.1:{port}", "-t", str(ROOT)], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        def call(action, method="GET", token=None, data=None, id=None, expected=200, name="capture.png", offset=None, origin=None):
            url = f"http://127.0.0.1:{port}/cloud/api.php?action={action}" + (f"&id={id}" if id else "")
            headers = {}
            if token: headers["Authorization"] = "Bearer " + token
            if data is not None: headers["X-File-Name"] = name
            if offset is not None: headers["X-Sync-Offset"] = str(offset)
            if origin is not None: headers["Origin"] = origin
            if method == "OPTIONS": headers["Access-Control-Request-Method"] = "PUT"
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
        call("sync_chunk", "OPTIONS", expected=204, origin="http://tauri.localhost")
        call("sync_chunk", "OPTIONS", expected=403, origin="https://unrelated.invalid")
        call("list", token=first, expected=403, origin="https://unrelated.invalid")
        assert json.loads(call("list", token=first))["files"] == []
        assert not json.loads(call("account", token=first))["billingAvailable"]
        call("billing_checkout", "POST", first, expected=503)
        call("billing_refresh", "POST", first, expected=503)
        call("billing_portal", "POST", first, expected=503)
        item = json.loads(call("upload", "PUT", first, PNG, expected=201))
        assert item["sha256"] == hashlib.sha256(PNG).hexdigest()
        assert json.loads(call("list", token=first))["used"] == len(PNG)
        # Bounded catalog, stable ties, global search and account isolation.
        other = json.loads(call("upload", "PUT", first, PNG, expected=201, name="second.png"))
        page = json.loads(call("list&limit=1&sort=name", token=first))
        assert page["total"] == 2 and page["nextOffset"] == 1 and page["files"][0]["id"] == item["id"]
        page = json.loads(call("list&limit=1&offset=1&sort=name", token=first))
        assert page["files"][0]["id"] == other["id"] and page["nextOffset"] is None
        page = json.loads(call("list&limit=1&q=SECOND", token=first))
        assert page["total"] == 1 and page["files"][0]["id"] == other["id"]
        assert json.loads(call("list&limit=1", token=second))["total"] == 0
        for invalid in ("limit=0", "limit=101", "limit[]=1", "limit=1&offset=-1", "limit=1&sort=unknown", "q=abc"):
            call("list&"+invalid, token=first, expected=400)
        call("delete", "DELETE", first, id=other["id"])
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
        call("trash_move", "POST", second, id=item["id"], expected=404)
        call("trash_move", "POST", first, id=item["id"])
        assert json.loads(call("list", token=first))["files"] == []
        assert json.loads(call("list", token=first))["used"] == len(PNG)
        assert json.loads(call("trash_list", token=first))["files"][0]["id"] == item["id"]
        assert json.loads(call("trash_list", token=second))["files"] == []
        page = json.loads(call("trash_list&limit=1", token=first))
        assert page["total"] == 1 and page["files"][0]["id"] == item["id"] and page["nextOffset"] is None
        assert json.loads(call("trash_list&limit=1", token=second))["total"] == 0
        call("download", token=first, id=item["id"], expected=404)
        call("trash_restore", "POST", second, id=item["id"], expected=404)
        export = json.loads(call("account_export", token=first))
        assert export["files"] == [] and export["trash"][0]["id"] == item["id"]
        assert first not in json.dumps(export) and hashlib.sha256(first.encode()).hexdigest() not in json.dumps(export)
        blob.write_bytes(corrupt)
        call("trash_restore", "POST", first, id=item["id"], expected=409)
        blob.write_bytes(PNG)
        call("trash_restore", "POST", first, id=item["id"])
        assert call("download", token=first, id=item["id"]) == PNG
        assert json.loads(call("trash_list", token=first))["files"] == []
        call("delete", "DELETE", first, id=item["id"])
        assert json.loads(call("list", token=first))["used"] == 0
        call("download", token=first, id=item["id"], expected=404)
        assert json.loads(call("list", token=second))["files"] == []
        call("list", token=invitation, expected=401)
        call("activate", "POST", expired, json.dumps({"token":"f" * 64}).encode(), expected=401)
        active = "c" * 64
        rotated = "d" * 64
        call("activate", "POST", invitation, json.dumps({"token":active}).encode())
        call("activate", "POST", invitation, json.dumps({"token":rotated}).encode(), expected=401)
        account_info = json.loads(call("account", token=active))
        assert account_info["uploadAllowed"]
        activated_item = json.loads(call("upload", "PUT", active, PNG, expected=201))
        call("rotate", "POST", active, json.dumps({"token":rotated}).encode())
        call("list", token=active, expected=401)
        call("rotate", "POST", rotated, json.dumps({"token":active}).encode(), expected=409)
        call("rotate", "POST", rotated, json.dumps({"token":first}).encode(), expected=409)
        assert call("download", token=rotated, id=activated_item["id"]) == PNG
        manager = ["php", str(ROOT/"cloud/manage.php"), account_info["account"]]
        subprocess.check_call(manager + ["entitlement", "2048", "1"], env=env)
        assert not json.loads(call("account", token=rotated))["uploadAllowed"]
        call("upload", "PUT", rotated, PNG, expected=403)
        assert call("download", token=rotated, id=activated_item["id"]) == PNG
        subprocess.check_call(manager + ["entitlement", "2048", "0"], env=env)
        assert json.loads(call("account", token=rotated))["quota"] == 2048
        subprocess.check_call(manager + ["suspend"], env=env)
        call("list", token=rotated, expected=401)
        subprocess.check_call(manager + ["resume"], env=env)
        assert call("download", token=rotated, id=activated_item["id"]) == PNG
        # Separate operator credentials, no user bearer authority or CSRF bypass.
        def admin_call(data=None, authorized=True, expected=200, operator='admin', key=None):
            headers = {}
            if authorized:
                headers["Authorization"] = "Basic " + base64.b64encode((operator + ":" + (key or operator_keys[operator])).encode()).decode()
            try:
                response = urlopen(Request(f"http://127.0.0.1:{port}/cloud/admin.php", headers=headers, data=data), timeout=5)
            except HTTPError as error:
                response = error
            with response:
                assert response.code == expected, (response.code, expected)
                return response.read()
        from urllib.parse import urlencode
        import re
        admin_call(authorized=False, expected=401)
        panel = admin_call()
        assert account_info["account"].encode() in panel
        assert rotated.encode() not in panel and active.encode() not in panel
        csrf = re.search(rb'name="csrf" value="([0-9a-f]{64})"', panel).group(1).decode()
        def admin_action(action, csrf_value=csrf, **fields):
            return urlencode(dict(account=account_info["account"], action=action, csrf=csrf_value, **fields)).encode()
        admin_call(admin_action("suspend", "invalid"), expected=403)
        assert call("download", token=rotated, id=activated_item["id"]) == PNG
        admin_call(admin_action("suspend"))
        call("list", token=rotated, expected=401)
        admin_call(admin_action("resume"))
        assert call("download", token=rotated, id=activated_item["id"]) == PNG
        admin_call(admin_action("entitlement", quota=1, expires=0), expected=409)
        admin_call(admin_action("entitlement", quota=4096, expires=0))
        assert json.loads(call("account", token=rotated))["quota"] == 4096
        # Named operators have independent CSRF and server-side capabilities.
        def operator_csrf(name):
            page = admin_call(operator=name)
            # Viewer deliberately has no mutation forms. Calculate the expected token
            # from the test-only secret to ensure role enforcement even with valid CSRF.
            import hmac
            return hmac.new(operator_keys[name].encode(), ("snapvere-admin-form-v2:"+name).encode(), hashlib.sha256).hexdigest()
        admin_call(operator="viewer", key="4"*64, expected=401)
        viewer_page = admin_call(operator="viewer")
        assert b'Create 24-hour invitation' not in viewer_page and b'Save manual entitlement' not in viewer_page
        admin_call(admin_action("suspend", operator_csrf("viewer")), operator="viewer", expected=403)
        admin_call(admin_action("entitlement", operator_csrf("support"), quota=8192, expires=0), operator="support", expected=403)
        admin_call(admin_action("suspend", operator_csrf("billing")), operator="billing", expected=403)
        admin_call(admin_action("billing_refresh", operator_csrf("viewer")), operator="viewer", expected=403)
        admin_call(admin_action("billing_refresh", operator_csrf("support")), operator="support", expected=403)
        admin_call(admin_action("billing_refresh", operator_csrf("billing")), operator="billing", expected=503)
        assert not json.loads(call("account",token=rotated))["billingSummary"]
        admin_call(admin_action("suspend", csrf), operator="support", expected=403)
        admin_call(admin_action("suspend", operator_csrf("support")), operator="support")
        call("list", token=rotated, expected=401)
        admin_call(admin_action("resume", operator_csrf("support")), operator="support")
        admin_call(admin_action("entitlement", operator_csrf("billing"), quota=8192, expires=0), operator="billing")
        assert json.loads(call("account", token=rotated))["quota"] == 8192
        assert b'Recent operator history' in admin_call() and b'billing' in admin_call()
        access_path=storage/("account-"+account_info["account"])/"access.json"
        state=json.loads(access_path.read_text())
        assert state["operatorHistory"][-1]["actor"]=="billing"
        assert state["operatorHistory"][-1]["quota"]==8192
        new_key="5"*64
        call("rotate","POST",rotated,json.dumps({"token":new_key}).encode())
        assert json.loads(access_path.read_text())["operatorHistory"]==state["operatorHistory"]
        rotated=new_key
        assert call("download",token=rotated,id=activated_item["id"])==PNG
        invite_data=urlencode(dict(action="invite",csrf=csrf,quota=1024)).encode()
        created=admin_call(invite_data)
        invite_token=re.search(rb'id="invitation" readonly value="([0-9a-f]{64})"',created).group(1).decode()
        assert invite_token.encode() not in admin_call()
        invited_key="6"*64
        call("activate","POST",invite_token,json.dumps({"token":invited_key}).encode())
        call("activate","POST",invite_token,json.dumps({"token":"7"*64}).encode(),expected=401)
        assert not json.loads(call("account",token=invited_key))["uploadAllowed"]
        call("upload","PUT",invited_key,PNG,expected=403)
        call("sync_begin","POST",invited_key,json.dumps({"name":"capture.png","size":len(PNG),"sha256":hashlib.sha256(PNG).hexdigest()}).encode(),expected=403)
        # Recovery is opt-in, independent, one-use and preserves account state/media.
        code="8"*64
        next_code="9"*64
        recovered_token="0"*64
        assert not json.loads(call("account",token=rotated))["recoveryEnabled"]
        call("recovery_setup","POST",rotated,json.dumps({"code":rotated}).encode(),expected=409)
        call("recovery_setup","POST",rotated,json.dumps({"code":code}).encode())
        assert json.loads(call("account",token=rotated))["recoveryEnabled"]
        assert code not in access_path.read_text()
        assert code.encode() not in admin_call()
        call("list",token=code,expected=401)
        call("recovery_setup","POST",rotated,json.dumps({"code":next_code,"previous":"b"*64}).encode(),expected=401)
        call("rotate","POST",rotated,json.dumps({"token":code}).encode(),expected=400)
        recovery_payload={"account":account_info["account"],"code":code,"token":recovered_token,"nextCode":next_code}
        def recover_request(payload,expected=200):
            return call("recover","POST",data=json.dumps(payload).encode(),expected=expected)
        recover_request(dict(recovery_payload,code="b"*64),401)
        recover_request(dict(recovery_payload,account=json.loads(call("account",token=invited_key))["account"]),401)
        recover_request(dict(recovery_payload,token=first),409)
        recover_request(dict(recovery_payload,nextCode=code),409)
        admin_call(admin_action("suspend"))
        recover_request(recovery_payload,401)
        admin_call(admin_action("resume"))
        before=json.loads(access_path.read_text())
        recover_request(recovery_payload)
        after=json.loads(access_path.read_text())
        assert all(after[k]==before[k] for k in ("quota","expires","suspended","operatorHistory"))
        assert after["recoveryHash"]==hashlib.sha256(next_code.encode()).hexdigest()
        assert after["hash"]==hashlib.sha256(recovered_token.encode()).hexdigest()
        recover_request(recovery_payload,401)
        call("list",token=rotated,expected=401)
        call("list",token=next_code,expected=401)
        rotated=recovered_token
        assert call("download",token=rotated,id=activated_item["id"])==PNG
        assert json.loads(call("account",token=rotated))["quota"]==8192
        # Verified email identity requires recovery proof and mailbox challenge.
        email="customer@example.invalid"
        password="a long test-only password"
        identity_payload={"email":email,"password":password,"recovery":next_code}
        def identity_request(action,body,token=None,expected=200):
            return call(action,"POST",token,json.dumps(body).encode(),expected=expected)
        identity_request("identity_enroll",identity_payload,invited_key,409)
        identity_request("identity_enroll",dict(identity_payload,recovery="b"*64),rotated,401)
        identity_request("identity_enroll",dict(identity_payload,email='"a,b"@example.invalid'),rotated,400)
        identity_request("identity_enroll",dict(identity_payload,email="one@example.invalid,two@example.invalid"),rotated,400)
        identity_request("identity_enroll",identity_payload,rotated)
        mail_file,=storage.glob("test-mail-*.json")
        mail=json.loads(mail_file.read_text())
        mail_file.unlink()
        assert mail["email"]==email and mail["account"]==account_info["account"]
        assert password not in access_path.read_text() and mail["code"] not in access_path.read_text()
        assert not json.loads(call("account",token=rotated))["emailVerified"]
        login_payload={"account":account_info["account"],"email":email,"password":password,"token":"a1"*32}
        identity_request("identity_login",login_payload,expected=401)
        identity_request("identity_enroll",identity_payload,rotated,429)
        identity_request("identity_verify",{"code":"b"*64},rotated,401)
        # Simulate challenge expiration without waiting or touching production.
        pending_state=json.loads(access_path.read_text())
        previous_expiry=pending_state["identityPending"]["expires"]
        pending_state["identityPending"]["expires"]=1
        access_path.write_text(json.dumps(pending_state))
        identity_request("identity_verify",{"code":mail["code"]},rotated,401)
        pending_state["identityPending"]["expires"]=previous_expiry
        access_path.write_text(json.dumps(pending_state))
        identity_request("identity_verify",{"code":mail["code"]},rotated)
        identity_request("identity_verify",{"code":mail["code"]},rotated,409)
        assert json.loads(call("account",token=rotated))["emailVerified"]
        assert email.encode() not in admin_call()
        identity_request("identity_login",dict(login_payload,password="wrong test password"),expected=401)
        identity_request("identity_login",dict(login_payload,email="other@example.invalid"),expected=401)
        admin_call(admin_action("suspend"))
        identity_request("identity_login",login_payload,expected=401)
        admin_call(admin_action("resume"))
        identity_request("identity_login",login_payload)
        call("list",token=rotated,expected=401)
        rotated=login_payload["token"]
        assert call("download",token=rotated,id=activated_item["id"])==PNG
        assert json.loads(call("account",token=rotated))["emailVerified"]
        new_token="a2"*32
        call("rotate","POST",rotated,json.dumps({"token":new_token}).encode())
        rotated=new_token
        assert json.loads(call("account",token=rotated))["emailVerified"]
        # Independent device credentials do not replace the primary token.
        device1="b1"*32
        device2="b2"*32
        identity_request("device_login",dict(login_payload,token=device1))
        identity_request("device_login",dict(login_payload,token=device2))
        assert not json.loads(call("account",token=rotated))["deviceSession"]
        status1=json.loads(call("account",token=device1))
        assert status1["deviceSession"] and status1["sessionExpires"]>time.time()
        assert call("download",token=device1,id=activated_item["id"])==PNG
        assert call("download",token=device2,id=activated_item["id"])==PNG
        sessions=json.loads(call("session_list",token=rotated))["sessions"]
        assert len(sessions)==2 and all("hash" not in s for s in sessions)
        assert device1 not in access_path.read_text() and device2 not in access_path.read_text()
        call("rotate","POST",device1,json.dumps({"token":"b3"*32}).encode(),expected=403)
        call("recovery_setup","POST",device1,json.dumps({"code":"b3"*32}).encode(),expected=403)
        call("billing_checkout","POST",device1,expected=403)
        call("delete","DELETE",device1,id=activated_item["id"],expected=403)
        call("session_revoke","DELETE",device1,id=sessions[1]["id"],expected=403)
        call("session_logout","POST",device1)
        call("list",token=device1,expected=401)
        assert call("download",token=device2,id=activated_item["id"])==PNG
        device2id=json.loads(call("account",token=device2))["sessionId"]
        call("session_revoke","DELETE",rotated,id=device2id)
        call("list",token=device2,expected=401)
        device3="b3"*32
        identity_request("device_login",dict(login_payload,token=device3))
        admin_call(admin_action("suspend"))
        call("list",token=device3,expected=401)
        admin_call(admin_action("resume"))
        call("list",token=device3,expected=401)
        device4="b4"*32
        identity_request("device_login",dict(login_payload,token=device4))
        rotated_next="b5"*32
        call("rotate","POST",rotated,json.dumps({"token":rotated_next}).encode())
        rotated=rotated_next
        call("list",token=device4,expected=401)
        assert call("download",token=rotated,id=activated_item["id"])==PNG
        for _ in range(5):
            identity_request("identity_login",dict(login_payload,password="wrong test password"),expected=401)
        identity_request("identity_login",dict(login_payload,token="a3"*32),expected=429)
        assert call("download",token=rotated,id=activated_item["id"])==PNG
        # Verified-mail password reset preserves originals and revokes previous credentials.
        reset_request={"account":account_info["account"],"email":email}
        assert json.loads(identity_request("password_reset_request",dict(reset_request,email="unknown@example.invalid")))["sent"]
        assert not list(storage.glob("test-mail-*.json"))
        identity_request("password_reset_request",reset_request)
        reset_mail,=storage.glob("test-mail-*.json")
        reset_code=json.loads(reset_mail.read_text())["code"]
        reset_mail.unlink()
        assert reset_code not in access_path.read_text()
        identity_request("password_reset_request",reset_request)
        assert not list(storage.glob("test-mail-*.json"))
        reset_payload=dict(reset_request,code=reset_code,password="replacement test password",token="c1"*32)
        identity_request("password_reset_finish",dict(reset_payload,code="b"*64),expected=401)
        identity_request("password_reset_finish",dict(reset_payload,token=rotated),expected=409)
        before_reset=json.loads(access_path.read_text())
        expired_reset=json.loads(access_path.read_text())
        expired_reset["passwordReset"]["expires"]=1
        access_path.write_text(json.dumps(expired_reset))
        identity_request("password_reset_finish",reset_payload,expected=401)
        access_path.write_text(json.dumps(before_reset))
        identity_request("password_reset_finish",reset_payload)
        identity_request("password_reset_finish",reset_payload,expected=401)
        call("list",token=rotated,expected=401)
        rotated=reset_payload["token"]
        after_reset=json.loads(access_path.read_text())
        assert all(after_reset[k]==before_reset[k] for k in ("quota","expires","recoveryHash","operatorHistory"))
        assert "passwordReset" not in after_reset and "identityLoginBudget" not in after_reset
        assert reset_payload["password"] not in access_path.read_text()
        identity_request("device_login",dict(login_payload,token="c2"*32),expected=401)
        identity_request("device_login",dict(login_payload,password=reset_payload["password"],token="c3"*32))
        call("session_logout","POST","c3"*32)
        assert call("download",token=rotated,id=activated_item["id"])==PNG
        # Public signup creates no account until verified and never grants paid storage.
        signup={"account":"f1"*16,"email":"new@example.invalid"}
        assert json.loads(call("registration_status"))["available"]
        identity_request("registration_start",signup)
        assert not (storage/("account-"+signup["account"])).exists()
        signup_mail,=storage.glob("test-mail-*.json")
        signup_code=json.loads(signup_mail.read_text())["code"]
        signup_mail.unlink()
        identity_request("registration_start",signup)
        assert not list(storage.glob("test-mail-*.json"))
        identity_request("registration_start",dict(signup,email="changed@example.invalid"),expected=409)
        # Simulate expiry, then retry with the same ID and a fresh challenge.
        signup_path=storage/"registration.json"
        signup_state=json.loads(signup_path.read_text())
        signup_state["pending"][signup["account"]]["expires"]=1
        signup_path.write_text(json.dumps(signup_state))
        identity_request("registration_start",signup)
        signup_mail,=storage.glob("test-mail-*.json")
        old_signup_code=signup_code
        signup_code=json.loads(signup_mail.read_text())["code"]
        signup_mail.unlink()
        assert old_signup_code!=signup_code
        assert signup_code not in (storage/"registration.json").read_text()
        identity_request("registration_start",dict(signup,account="f2"*16),expected=429)
        signup_finish=dict(signup,code=signup_code,password="new verified test password",token="f3"*32)
        identity_request("registration_finish",dict(signup_finish,code=old_signup_code),expected=401)
        identity_request("registration_finish",dict(signup_finish,code="b"*64),expected=401)
        identity_request("registration_finish",dict(signup_finish,token=signup_code),expected=409)
        identity_request("registration_finish",dict(signup_finish,email="other@example.invalid"),expected=401)
        assert not (storage/("account-"+signup["account"])).exists()
        identity_request("registration_finish",signup_finish,expected=201)
        published=storage/("account-"+signup["account"])/"access.json"
        original=published.read_bytes()
        assert json.loads(identity_request("registration_finish",signup_finish,expected=200))["updated"]
        identity_request("registration_finish",dict(signup_finish,code=old_signup_code),expected=401)
        identity_request("registration_finish",dict(signup_finish,password="wrong test password"),expected=401)
        identity_request("registration_finish",dict(signup_finish,token="d1"*32),expected=401)
        assert published.read_bytes()==original
        receipt=json.loads(original)["registrationReceipt"]
        assert receipt["codeHash"]==hashlib.sha256(signup_code.encode()).hexdigest()
        assert signup_code.encode() not in original
        # Simulate the durable boundary after staging and reserving the token,
        # before account-directory publication. Retry resumes the same state.
        interrupted={"account":"f5"*16,"email":"interrupted@example.invalid"}
        identity_request("registration_start",interrupted)
        interrupted_mail,=storage.glob("test-mail-*.json")
        interrupted_code=json.loads(interrupted_mail.read_text())["code"]
        interrupted_mail.unlink()
        interrupted_finish=dict(interrupted,code=interrupted_code,password="interrupted test password",token="f6"*32)
        interrupted_hash=hashlib.sha256(interrupted_finish["token"].encode()).hexdigest()
        staged=storage/("registration-stage-"+interrupted["account"])
        staged.mkdir(mode=0o700)
        password_hash=subprocess.check_output(["php","-r","echo password_hash($argv[1],PASSWORD_DEFAULT);",interrupted_finish["password"]],text=True)
        proof=json.loads(signup_path.read_text())["pending"][interrupted["account"]]
        access={"hash":interrupted_hash,"quota":8192,"expires":1,"suspended":False,
            "identity":{"email":interrupted["email"],"passwordHash":password_hash,"verifiedAt":int(time.time())},
            "registrationReceipt":{"codeHash":proof["hash"],"expires":proof["expires"]}}
        staged_access=staged/"access.json"
        staged_access.write_text(json.dumps(access))
        staged_access.chmod(0o600)
        reserved=storage/("token-"+interrupted_hash+".json")
        reserved.write_text(json.dumps({"account":interrupted["account"],"quota":8192,"kind":"managed"}))
        reserved.chmod(0o600)
        identity_request("registration_finish",dict(interrupted_finish,token="f7"*32),expected=409)
        identity_request("registration_finish",interrupted_finish,expected=201)
        assert not staged.exists()
        assert json.loads(call("account",token=interrupted_finish["token"]))["account"]==interrupted["account"]
        identity_request("registration_finish",interrupted_finish,expected=200)
        # Once the receipt expires, even exact retries cannot acknowledge it.
        completed=storage/("account-"+interrupted["account"])/"access.json"
        expired_receipt=json.loads(completed.read_text())
        expired_receipt["registrationReceipt"]["expires"]=1
        completed.write_text(json.dumps(expired_receipt))
        identity_request("registration_finish",interrupted_finish,expected=401)
        registered=signup_finish["token"]
        registered_state=json.loads(call("account",token=registered))
        assert registered_state["emailVerified"] and not registered_state["uploadAllowed"]
        assert registered_state["account"]==signup["account"] and registered_state["quota"]==8192
        call("upload","PUT",registered,PNG,expected=403)
        assert json.loads(call("list",token=registered))["files"]==[]
        identity_request("device_login",dict(signup,password=signup_finish["password"],token="f4"*32))
        call("session_logout","POST","f4"*32)
        recovery="e1"*32
        identity_request("recovery_setup",{"code":recovery},registered)
        setup=json.loads(identity_request("mfa_begin",{"password":signup_finish["password"],"recovery":recovery},registered))
        assert len(setup["codes"])==8 and len(set(setup["codes"]))==8
        secret=base64.b32decode(setup["secret"])
        def totp(step):
            digest=hmac.new(secret,struct.pack(">Q",step),hashlib.sha1).digest()
            at=digest[-1]&15
            return str((struct.unpack(">I",digest[at:at+4])[0]&0x7fffffff)%1000000).zfill(6)
        step=int(time.time())//30
        identity_request("mfa_confirm",{"code":totp(step),"saved":True},registered)
        assert json.loads(call("account",token=registered))["mfaEnabled"]
        state_path=storage/("account-"+signup["account"])/"access.json"
        assert secret.hex() not in state_path.read_text() and setup["codes"][0] not in state_path.read_text()
        login=dict(signup,password=signup_finish["password"],token="e2"*32)
        identity_request("device_login",login,expected=401)
        identity_request("device_login",dict(login,mfa=totp(step)),expected=401)
        identity_request("device_login",dict(login,mfa=setup["codes"][0]))
        identity_request("device_login",dict(login,token="e3"*32,mfa=setup["codes"][0]),expected=401)
        identity_request("mfa_disable",{"password":signup_finish["password"],"mfa":setup["codes"][1]}, "e2"*32,403)
        identity_request("recover",{"account":signup["account"],"code":recovery,"token":"e4"*32,"nextCode":"e5"*32},expected=401)
        call("rotate","POST",registered,json.dumps({"token":"e6"*32}).encode())
        registered="e6"*32
        assert json.loads(call("account",token=registered))["mfaEnabled"]
        identity_request("mfa_disable",{"password":signup_finish["password"],"mfa":setup["codes"][1]},registered)
        assert not json.loads(call("account",token=registered))["mfaEnabled"]
        identity_request("device_login",dict(login,token="e7"*32))
        call("session_logout","POST","e7"*32)
        assert call("download",token=rotated,id=activated_item["id"])==PNG
        # Hosted links are revocable private capabilities for existing media.
        link_id=activated_item["id"]
        call("link_create","POST",invited_key,id=link_id,expected=403)
        call("link_create","POST",second,id=link_id,expected=403)
        def share_create():
            record=json.loads(call("link_create","POST",rotated,id=link_id,expected=201))
            assert record["url"].startswith("https://snpv.re/cloud/shared.php#")
            return record["url"].split("#")[1]
        def share_read(key,mode="download",expected=200):
            body=urlencode(dict(key=key,mode=mode)).encode()
            try:
                response=urlopen(Request(f"http://127.0.0.1:{port}/cloud/shared.php",data=body),timeout=5)
            except HTTPError as error:
                response=error
            with response:
                assert response.code==expected,(response.code,expected)
                return response.read()
        key=share_create()
        assert share_read(key)==PNG
        assert share_read(key,"preview")==PNG
        share_read(key,"video_prepare",expected=415)
        # ISO BMFF transport fixture: exercise byte ranges, not codec playback.
        mp4=bytes.fromhex("00000018667479706d703432000000006d70343269736f6d")+bytes.fromhex("0000000866726565")
        video=json.loads(call("upload","PUT",rotated,mp4,name="range.mp4",expected=201))
        assert video["mime"]=="video/mp4"
        video_key=json.loads(call("link_create","POST",rotated,id=video["id"],expected=201))["url"].split("#")[1]
        video_base=f"http://127.0.0.1:{port}/cloud/shared.php"
        from http.cookies import SimpleCookie
        with urlopen(Request(video_base,data=urlencode(dict(key=video_key,mode="video_prepare")).encode()),timeout=5) as response:
            player=json.loads(response.read())["player"]
            cookie=SimpleCookie();cookie.load(response.headers["Set-Cookie"])
            cookie_name="__Secure-snapvere-video-"+player
            playback_cookie=cookie[cookie_name].value
            assert playback_cookie.startswith(video_key+".") and playback_cookie!=video_key
            assert cookie[cookie_name]["secure"]
            assert cookie[cookie_name]["httponly"] and cookie[cookie_name]["samesite"]=="Strict"
            assert cookie[cookie_name]["path"]=="/cloud/shared.php"
        def video_read(range_value=None,expected=206,authorized=True,credential=None,selector=None):
            selected=selector or player
            headers={"Cookie":"__Secure-snapvere-video-"+selected+"="+(credential or playback_cookie)} if authorized else {}
            if range_value is not None: headers["Range"]=range_value
            try:
                response=urlopen(Request(video_base+"?player="+selected,headers=headers),timeout=5)
            except HTTPError as error:
                response=error
            with response:
                assert response.code==expected,(response.code,expected)
                return response.read(),response.headers
        video_read("bytes=0-7",404,False)
        video_read("bytes=0-7",404,credential=video_key)
        video_read("bytes=0-7",404,selector="e"*32)
        import time, hmac
        _,stamp,signature=playback_cookie.split(".")
        video_read("bytes=0-7",404,credential=video_key+"."+str(int(stamp)+1)+"."+signature)
        link_file=storage/("account-"+account_info["account"])/("share-"+video["id"]+".json")
        record=json.loads(link_file.read_text())
        expired_payload=video_key+"."+str(int(time.time())-1)
        expired_sig=hmac.new(record["playerKey"].encode(),("snapvere-player-v1:"+player+":"+expired_payload).encode(),hashlib.sha256).hexdigest()
        video_read("bytes=0-7",404,credential=expired_payload+"."+expired_sig)
        data,headers=video_read("bytes=0-7")
        assert data==mp4[:8] and headers["Content-Range"]==f"bytes 0-7/{len(mp4)}"
        assert headers["Content-Type"]=="video/mp4" and headers["Accept-Ranges"]=="bytes"
        assert video_read("bytes=-4")[0]==mp4[-4:]
        assert video_read("bytes=5-19")[0]==mp4[5:20]
        assert video_read("bytes=8-")[0]==mp4[8:]
        assert video_read(None,200)[0]==mp4
        video_read("bytes=9999-",416)
        video_read("bytes=0-1,4-5",416)
        video_blob=storage/("account-"+account_info["account"])/(video["id"]+".blob")
        video_blob.write_bytes(mp4[:-1]+b"X")
        video_read("bytes=0-7",409)
        video_blob.write_bytes(mp4)
        call("link_revoke","DELETE",rotated,id=video["id"])
        video_read("bytes=0-7",404)
        call("delete","DELETE",rotated,id=video["id"])
        assert key not in (storage/("account-"+account_info["account"])/("share-"+link_id+".json")).read_text()
        assert key.encode() not in admin_call()
        share_read("b"*64,expected=404)
        key2=share_create()
        share_read(key,expected=404)
        assert share_read(key2)==PNG
        admin_call(admin_action("suspend"))
        share_read(key2,expected=404)
        admin_call(admin_action("resume"))
        assert share_read(key2)==PNG
        link_path=storage/("account-"+account_info["account"])/("share-"+link_id+".json")
        link_state=json.loads(link_path.read_text())
        expired_link=dict(link_state,expires=1)
        link_path.write_text(json.dumps(expired_link))
        share_read(key2,expected=404)
        link_path.write_text(json.dumps(link_state))
        shared_blob=link_path.parent/(link_id+".blob")
        shared_blob.write_bytes(corrupt)
        share_read(key2,expected=409)
        shared_blob.write_bytes(PNG)
        call("link_revoke","DELETE",rotated,id=link_id)
        share_read(key2,expected=404)
        assert call("download",token=rotated,id=link_id)==PNG
        # Resumable storage protocol, independent of the legacy raw uploader.
        manifest = json.dumps({"name":"sync.png","size":len(PNG),"sha256":hashlib.sha256(PNG).hexdigest()}).encode()
        sync = json.loads(call("sync_begin", "POST", rotated, manifest))
        sid = sync["id"]
        assert sync["offset"] == 0 and not sync["complete"]
        call("sync_chunk", "PUT", second, PNG[:16], id=sid, offset=0, expected=404)
        call("sync_finish", "POST", rotated, id=sid, expected=409)
        assert json.loads(call("sync_chunk", "PUT", rotated, PNG[:16], id=sid, offset=0))["offset"] == 16
        call("sync_chunk", "PUT", rotated, PNG[:16], id=sid, offset=0, expected=409)
        assert json.loads(call("sync_begin", "POST", rotated, manifest))["offset"] == 16
        assert json.loads(call("sync_chunk", "PUT", rotated, PNG[16:], id=sid, offset=16))["offset"] == len(PNG)
        assert json.loads(call("sync_finish", "POST", rotated, id=sid))["complete"]
        assert json.loads(call("sync_begin", "POST", rotated, manifest))["complete"]
        assert call("download", token=rotated, id=sid) == PNG
        # Deleting an original permanently revokes its capability even when
        # the same resumable content ID is subsequently recreated.
        old_share=json.loads(call("link_create","POST",rotated,id=sid,expected=201))["url"].split("#")[1]
        assert share_read(old_share)==PNG
        call("delete","DELETE",rotated,id=sid)
        share_read(old_share,expected=404)
        resumed=json.loads(call("sync_begin","POST",rotated,manifest))
        assert resumed["id"]==sid and resumed["offset"]==0
        call("sync_chunk","PUT",rotated,PNG,id=sid,offset=0)
        call("sync_finish","POST",rotated,id=sid)
        share_read(old_share,expected=404)
        assert call("download",token=rotated,id=sid)==PNG
        # Simulate interruption immediately after moving visible metadata.
        sync_blob, = storage.glob("account-*/" + sid + ".blob")
        sync_meta = sync_blob.with_suffix(".json")
        marker = sync_blob.with_suffix(".deleted")
        sync_meta.rename(marker)
        call("sync_begin", "POST", rotated, manifest, expected=409)
        recovered = json.loads(call("list", token=rotated))
        assert recovered["recoveryPending"] == 0
        assert sync_meta.exists() and not marker.exists()
        assert call("download", token=rotated, id=sid) == PNG
        # Same-size altered original remains protected for operator recovery.
        sync_meta.rename(marker)
        sync_blob.write_bytes(corrupt)
        assert json.loads(call("list", token=rotated))["recoveryPending"] == 1
        assert marker.exists() and sync_blob.read_bytes() == corrupt
        sync_blob.write_bytes(PNG)
        assert json.loads(call("list", token=rotated))["recoveryPending"] == 0
        call("sync_abort", "DELETE", rotated, id=sid, expected=409)
        # Interruption after the explicitly requested original was removed.
        sync_meta.rename(marker)
        sync_blob.unlink()
        call("sync_begin", "POST", rotated, manifest, expected=409)
        assert json.loads(call("list", token=rotated))["recoveryPending"] == 0
        assert not marker.exists() and not sync_blob.with_suffix(".sync").exists()
        assert json.loads(call("sync_begin", "POST", rotated, manifest))["offset"] == 0
        call("sync_abort", "DELETE", rotated, id=sid)
        legacy_next = "e" * 64
        call("rotate", "POST", second, json.dumps({"token":legacy_next}).encode())
        call("list", token=second, expected=401)
        assert json.loads(call("list", token=legacy_next))["files"] == []
        # Explicit migration of all existing verified identities; do not
        # choose between duplicate case-folded email addresses.
        for n, mailbox in ((91,"Duplicate@example.invalid"),(92,"duplicate@example.invalid")):
            duplicate_dir=storage/("account-"+format(n,"02x")*16)
            duplicate_dir.mkdir(mode=0o700)
            duplicate_state={"hash":format(n,"02x")*32,"quota":1024,"expires":0,"suspended":False,
                "identity":{"email":mailbox,"passwordHash":password_hash,"verifiedAt":int(time.time())}}
            (duplicate_dir/"access.json").write_text(json.dumps(duplicate_state))
            (duplicate_dir/"access.json").chmod(0o600)
        email_login={"email":email.upper(),"password":reset_payload["password"],"token":"81"*32}
        identity_request("email_device_login",email_login,expected=503)
        migration_cli=["php",str(ROOT/"cloud/email_identity.php")]
        before_files={p:hashlib.sha256(p.read_bytes()).hexdigest() for p in storage.glob("account-*/access.json")}
        preflight=json.loads(subprocess.check_output(migration_cli+["preflight"],env=env,text=True))
        assert not preflight["indexPresent"] and preflight["conflictingMailboxes"]==1
        migrated=json.loads(subprocess.check_output(migration_cli+["migrate"],env=env,text=True))
        assert all(hashlib.sha256(p.read_bytes()).hexdigest()==digest for p,digest in before_files.items())
        verified=json.loads(subprocess.check_output(migration_cli+["verify"],env=env,text=True))
        assert verified["consistent"] and verified["conflictingMailboxes"]==1 and verified["verifiedAccounts"]==migrated["verifiedAccounts"]
        orphan=storage/"email-index-v1"/("email-"+"0"*64+".json")
        orphan.write_text(json.dumps({"account":"0"*32}));orphan.chmod(0o600)
        invalid=subprocess.run(migration_cli+["verify"],env=env,text=True,capture_output=True)
        assert invalid.returncode==2 and json.loads(invalid.stdout)["orphanRecords"]==1 and orphan.exists()
        orphan.unlink()
        assert json.loads(subprocess.check_output(migration_cli+["verify"],env=env,text=True))["consistent"]
        assert migrated["verifiedAccounts"]>=5 and migrated["conflictingMailboxes"]==1
        assert subprocess.run(["php",str(ROOT/"cloud/email_identity.php"),"migrate"],env=env,
            stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL).returncode!=0
        assert json.loads(identity_request("email_device_login",email_login))["updated"]
        assert call("download",token=email_login["token"],id=activated_item["id"])==PNG
        assert json.loads(call("account",token=email_login["token"]))["deviceSession"]
        call("session_logout","POST",email_login["token"])
        call("list",token=email_login["token"],expected=401)
        generic_failure=identity_request("email_device_login",dict(email_login,email="missing@example.invalid",token="82"*32),expected=401)
        assert identity_request("email_device_login",dict(email_login,password="wrong test password",token="83"*32),expected=401)==generic_failure
        assert identity_request("email_device_login",dict(email_login,email="duplicate@example.invalid",password=interrupted_finish["password"],token="84"*32),expected=401)==generic_failure
        # Confirm a new authenticator on the previously registered account.
        setup=json.loads(identity_request("mfa_begin",{"password":signup_finish["password"],"recovery":recovery},registered))
        secret=base64.b32decode(setup["secret"])
        identity_request("mfa_confirm",{"code":totp(int(time.time())//30),"saved":True},registered)
        email_mfa={"email":signup["email"],"password":signup_finish["password"],"token":"85"*32}
        challenge=json.loads(identity_request("email_device_login",email_mfa))
        assert challenge["mfaRequired"] and "updated" not in challenge and "account" not in challenge
        call("list",token=email_mfa["token"],expected=401)
        factor={"email":signup["email"],"challenge":challenge["challenge"],"token":email_mfa["token"],"mfa":setup["codes"][0]}
        assert challenge["challenge"] not in state_path.read_text()
        assert identity_request("email_device_mfa",dict(factor,token="86"*32),expected=401)==generic_failure
        identity_request("email_device_mfa",dict(factor,mfa="00000000000000000000000000000000"),expected=401)
        identity_request("email_device_mfa",factor)
        assert json.loads(call("account",token=email_mfa["token"]))["deviceSession"]
        identity_request("email_device_mfa",factor,expected=401)
        call("session_logout","POST",email_mfa["token"])
        # A fresh challenge cannot be used after credential rotation.
        email_mfa["token"]="87"*32
        challenge=json.loads(identity_request("email_device_login",email_mfa))
        call("rotate","POST",registered,json.dumps({"token":"88"*32}).encode())
        registered="88"*32
        identity_request("email_device_mfa",dict(factor,challenge=challenge["challenge"],token=email_mfa["token"],mfa=setup["codes"][1]),expected=401)
        call("list",token=email_mfa["token"],expected=401)
        # Registration against an already verified mailbox fails only after
        # possession of its mail code has been demonstrated. No account is merged.
        duplicate_signup={"account":"89"*16,"email":signup["email"]}
        identity_request("registration_start",duplicate_signup)
        duplicate_mail,=storage.glob("test-mail-*.json")
        duplicate_code=json.loads(duplicate_mail.read_text())["code"]
        duplicate_mail.unlink()
        identity_request("registration_finish",dict(duplicate_signup,code=duplicate_code,password="duplicate test password",token="89"*32),expected=409)
        assert not (storage/("account-"+duplicate_signup["account"])).exists()
        # A new verified mailbox is indexed under the same lock as publication.
        fresh_signup={"account":"8a"*16,"email":"indexed@example.invalid"}
        identity_request("registration_start",fresh_signup)
        fresh_mail,=storage.glob("test-mail-*.json")
        fresh_code=json.loads(fresh_mail.read_text())["code"]
        fresh_mail.unlink()
        fresh_password="fresh indexed password"
        identity_request("registration_finish",dict(fresh_signup,code=fresh_code,password=fresh_password,token="8a"*32),expected=201)
        identity_request("email_device_login",{"email":fresh_signup["email"].upper(),"password":fresh_password,"token":"8b"*32})
        assert json.loads(call("account",token="8b"*32))["account"]==fresh_signup["account"]
        call("session_logout","POST","8b"*32)
        assert call("download",token=rotated,id=activated_item["id"])==PNG
        # The new signup path is disabled until a real versioned policy is
        # provisioned. The following legal text is an isolated test fixture.
        identity_request("registration_policy",{},expected=503)
        policy_path=storage/"registration-policy.json"
        policy_path.write_text(json.dumps({"version":"isolated-test-policy-v1","terms":"Isolated test terms","privacy":"Isolated test privacy"}))
        policy_path.chmod(0o600)
        policy=json.loads(identity_request("registration_policy",{}))
        assert policy["terms"]=="Isolated test terms" and policy["privacy"]=="Isolated test privacy"
        modern={"email":"modern@example.invalid","password":"correct modern test password","policyVersion":policy["version"],
            "policyDigest":policy["digest"],"accepted":"yes"}
        identity_request("email_registration_start",dict(modern,accepted="no"),expected=409)
        identity_request("email_registration_start",dict(modern,password="a"*20),expected=400)
        identity_request("registration_start",{"account":"8c"*16,"email":"legacy-new@example.invalid"},expected=409)
        draft=json.loads(identity_request("email_registration_start",modern))["registration"]
        modern_mail,=storage.glob("test-mail-*.json")
        modern_code=json.loads(modern_mail.read_text())["code"]
        modern_mail.unlink()
        assert json.loads(identity_request("email_registration_start",modern))["registration"]==draft
        assert json.loads(identity_request("email_registration_start",dict(modern,password="another valid test password")))["registration"]!=draft
        assert not list(storage.glob("test-mail-*.json"))
        assert not (storage/("account-"+draft)).exists()
        modern_finish=dict(modern,registration=draft,code=modern_code,token="8d"*32)
        identity_request("registration_finish",{"account":draft,"email":modern["email"],"password":modern["password"],"code":modern_code,"token":"8d"*32},expected=401)
        identity_request("email_registration_finish",dict(modern_finish,policyDigest="0"*64),expected=409)
        # Simulate a verified interrupted stage whose original client lost
        # its volatile token. A fresh token is bound only after exact proof.
        modern_stage=storage/("registration-stage-"+draft)
        modern_stage.mkdir(mode=0o700)
        modern_pending=json.loads(signup_path.read_text())["pending"][draft]
        old_token="8e"*32
        old_hash=hashlib.sha256(old_token.encode()).hexdigest()
        consent={"version":policy["version"],"digest":policy["digest"],"acceptedAt":modern_pending["acceptedAt"]}
        modern_access={"hash":old_hash,"quota":8192,"expires":1,"suspended":False,
            "identity":{"email":modern["email"],"passwordHash":modern_pending["passwordHash"],"verifiedAt":int(time.time())},
            "registrationReceipt":{"codeHash":modern_pending["hash"],"expires":modern_pending["expires"]},
            "registrationConsent":consent}
        (modern_stage/"access.json").write_text(json.dumps(modern_access))
        (modern_stage/"access.json").chmod(0o600)
        old_lookup=storage/("token-"+old_hash+".json")
        old_lookup.write_text(json.dumps({"account":draft,"quota":8192,"kind":"managed"}))
        old_lookup.chmod(0o600)
        identity_request("email_registration_finish",modern_finish,expected=201)
        assert not modern_stage.exists()
        assert json.loads(call("account",token=modern_finish["token"]))["account"]==draft
        call("list",token=old_token,expected=401)
        assert json.loads(identity_request("email_registration_finish",modern_finish))["updated"]
        modern_record=json.loads((storage/("account-"+draft)/"access.json").read_text())
        assert modern_record["registrationConsent"]==consent
        call("rotate","POST",modern_finish["token"],json.dumps({"token":"90"*32}).encode())
        assert json.loads((storage/("account-"+draft)/"access.json").read_text())["registrationConsent"]==consent
        call("list",token=modern_finish["token"],expected=401)
        assert modern["password"] not in json.dumps(modern_record) and modern_code not in json.dumps(modern_record)
        identity_request("email_device_login",{"email":modern["email"],"password":modern["password"],"token":"8f"*32})
        assert json.loads(call("account",token="8f"*32))["deviceSession"]
        profile=json.loads(call("account_profile",token="8f"*32))
        assert profile["account"]==draft and profile["email"]==modern["email"] and profile["deviceSession"]
        assert profile["quota"]==8192 and profile["used"]==0 and profile["consent"]=={"version":consent["version"],"acceptedAt":consent["acceptedAt"]}
        assert set(profile)=={"account","deviceSession","sessionExpires","email","emailVerifiedAt","displayName","quota","used","uploadAllowed","hasSubscription","mfaEnabled","recoveryEnabled","consent"}
        call("account_profile",token="00"*32,expected=401)
        call("session_logout","POST","8f"*32)
        call("account_profile",token="8f"*32,expected=401)
        # Email-only reset never exposes account identifiers. The verified
        # mailbox and code authorize the change, with MFA if configured.
        unknown_reset=identity_request("email_password_reset_request",{"email":"missing-reset@example.invalid"})
        assert json.loads(unknown_reset)["sent"]
        assert not list(storage.glob("test-mail-*.json"))
        assert identity_request("email_password_reset_request",{"email":modern["email"]})==unknown_reset
        modern_reset_mail,=storage.glob("test-mail-*.json")
        modern_reset_code=json.loads(modern_reset_mail.read_text())["code"]
        modern_reset_mail.unlink()
        modern_reset={"email":modern["email"],"code":modern_reset_code,"password":"new modern reset password","token":"93"*32}
        identity_request("email_password_reset_finish",dict(modern_reset,code="a"*64),expected=401)
        identity_request("email_password_reset_finish",modern_reset)
        call("list",token="90"*32,expected=401)
        assert json.loads(call("account",token=modern_reset["token"]))["account"]==draft
        identity_request("email_password_reset_finish",modern_reset,expected=401)
        assert json.loads((storage/("account-"+draft)/"access.json").read_text())["registrationConsent"]==consent
        identity_request("email_device_login",{"email":modern["email"],"password":modern["password"],"token":"95"*32},expected=401)
        identity_request("email_device_login",{"email":modern["email"],"password":modern_reset["password"],"token":"95"*32})
        call("session_logout","POST","95"*32)
        # Existing MFA account requires a second, separately bound challenge.
        identity_request("email_password_reset_request",{"email":signup["email"]})
        mfa_reset_mail,=storage.glob("test-mail-*.json")
        mfa_reset_code=json.loads(mfa_reset_mail.read_text())["code"]
        mfa_reset_mail.unlink()
        mfa_reset={"email":signup["email"],"code":mfa_reset_code,"password":"new MFA reset password","token":"94"*32}
        proof=json.loads(identity_request("email_password_reset_finish",mfa_reset))
        assert proof["mfaRequired"] and "updated" not in proof and "account" not in proof
        assert proof["challenge"] not in state_path.read_text() and mfa_reset["password"] not in state_path.read_text()
        assert json.loads(call("account",token=registered))["account"]==signup["account"]
        call("list",token=mfa_reset["token"],expected=401)
        reset_factor={"email":signup["email"],"challenge":proof["challenge"],"token":mfa_reset["token"],"mfa":setup["codes"][1]}
        identity_request("email_password_reset_mfa",dict(reset_factor,token="96"*32),expected=401)
        identity_request("email_password_reset_mfa",dict(reset_factor,mfa="00000000000000000000000000000000"),expected=401)
        identity_request("email_password_reset_mfa",reset_factor)
        call("list",token=registered,expected=401)
        assert json.loads(call("account",token=mfa_reset["token"]))["mfaEnabled"]
        identity_request("email_password_reset_mfa",reset_factor,expected=401)
        assert "emailResetChallenge" not in json.loads(state_path.read_text())
        after_reset_login={"email":signup["email"],"password":mfa_reset["password"],"token":"96"*32}
        post_reset_challenge=json.loads(identity_request("email_device_login",after_reset_login))
        identity_request("email_device_mfa",{"email":signup["email"],"challenge":post_reset_challenge["challenge"],"token":"96"*32,"mfa":setup["codes"][2]})
        call("session_logout","POST","96"*32)
        # New security operations never disclose or issue a primary bearer.
        password=modern_reset["password"]
        token_a=os.urandom(32).hex()
        token_b=os.urandom(32).hex()
        identity_request("email_device_login",{"email":modern["email"],"password":password,"token":token_a})
        identity_request("email_device_login",{"email":modern["email"],"password":password,"token":token_b})
        recovery_code=os.urandom(32).hex()
        identity_request("device_recovery_setup",{"password":password,"code":recovery_code},modern_reset["token"],403)
        identity_request("device_billing_status",{"password":password,"mfa":""},modern_reset["token"],403)
        identity_request("device_billing_status",{"password":"incorrect test password","mfa":""},token_a,401)
        billing_status=json.loads(identity_request("device_billing_status",{"password":password,"mfa":""},token_a))
        assert billing_status["account"]==draft and billing_status["deviceSession"] and not billing_status["billingAvailable"]
        identity_request("device_billing_checkout",{"password":password,"mfa":""},token_a,503)
        identity_request("device_profile_update",{"password":password,"mfa":"","displayName":"<script>"},token_a,400)
        identity_request("device_profile_update",{"password":password,"mfa":"","displayName":"Željka Test"},token_a)
        assert json.loads(call("account_profile",token=token_a))["displayName"]=="Željka Test"
        identity_request("device_recovery_setup",{"password":"incorrect test password","code":recovery_code},token_a,401)
        identity_request("device_recovery_setup",{"password":password,"code":recovery_code},token_a)
        identity_request("device_recovery_setup",{"password":password,"code":os.urandom(32).hex()},token_b,409)
        session_b=json.loads(call("account",token=token_b))["sessionId"]
        identity_request("device_session_revoke",{"password":"incorrect test password","id":session_b},token_a,401)
        identity_request("device_session_revoke",{"password":password,"id":session_b},token_a)
        call("list",token=token_b,expected=401)
        assert json.loads(call("account",token=token_a))["deviceSession"]
        identity_request("mfa_begin",{"password":password,"recovery":recovery_code},token_a,403)
        mfa_setup=json.loads(identity_request("device_mfa_begin",{"password":password,"recovery":recovery_code},token_a))
        assert set(mfa_setup)=={"secret","codes"} and len(mfa_setup["codes"])==8
        secret=base64.b32decode(mfa_setup["secret"])
        code_now=totp(int(time.time())//30)
        token_c=os.urandom(32).hex()
        identity_request("email_device_login",{"email":modern["email"],"password":password,"token":token_c})
        proof={"password":password,"code":code_now,"saved":True}
        identity_request("device_mfa_confirm",proof,token_c,409)
        identity_request("mfa_confirm",proof,modern_reset["token"],409)
        identity_request("device_mfa_confirm",proof,token_a)
        call("list",token=token_a,expected=401)
        call("list",token=token_c,expected=401)
        token_d=os.urandom(32).hex()
        challenge=json.loads(identity_request("email_device_login",{"email":modern["email"],"password":password,"token":token_d}))
        identity_request("email_device_mfa",{"email":modern["email"],"challenge":challenge["challenge"],"token":token_d,"mfa":mfa_setup["codes"][0]})
        identity_request("device_billing_status",{"password":password,"mfa":mfa_setup["codes"][0]},token_d,401)
        identity_request("device_billing_status",{"password":password,"mfa":""},token_d,401)
        identity_request("device_mfa_regenerate",{"password":password,"mfa":mfa_setup["codes"][0]},token_d,401)
        new_codes=json.loads(identity_request("device_mfa_regenerate",{"password":password,"mfa":mfa_setup["codes"][1]},token_d))["codes"]
        assert len(new_codes)==8 and not set(new_codes)&set(mfa_setup["codes"])
        identity_request("device_mfa_disable",{"password":password,"mfa":mfa_setup["codes"][2]},token_d,401)
        identity_request("device_mfa_disable",{"password":password,"mfa":new_codes[0]},token_d)
        call("list",token=token_d,expected=401)
        assert not json.loads(call("account",token=modern_reset["token"]))["mfaEnabled"]
        assert json.loads(call("account_profile",token=modern_reset["token"]))["displayName"]=="Željka Test"
        assert json.loads((storage/("account-"+draft)/"access.json").read_text())["registrationConsent"]==consent
        # Both mailboxes must prove possession, on the same fresh device.
        change_a=os.urandom(32).hex()
        change_b=os.urandom(32).hex()
        old_email=modern["email"]
        new_email="changed-modern@example.invalid"
        for bearer in (change_a,change_b):
            identity_request("email_device_login",{"email":old_email,"password":password,"token":bearer})
        change={"email":new_email,"password":password,"mfa":""}
        identity_request("device_email_change_start",change,modern_reset["token"],403)
        identity_request("device_email_change_start",dict(change,password="incorrect test password"),change_a,401)
        identity_request("device_email_change_start",change,change_a)
        mails={}
        for path in storage.glob("test-mail-*.json"):
            record=json.loads(path.read_text())
            mails[record["email"]]=record["code"]
            path.unlink()
        assert set(mails)=={old_email,new_email}
        record_path=storage/("account-"+draft)/"access.json"
        assert all(code not in record_path.read_text() for code in mails.values())
        assert json.loads(call("account_profile",token=change_a))["email"]==old_email
        proof={"oldCode":mails[old_email],"newCode":mails[new_email]}
        identity_request("device_email_change_finish",proof,change_b,401)
        identity_request("device_email_change_finish",dict(proof,newCode="0"*64),change_a,401)
        # Reconstruct a crash after the reservation but before account commit.
        import hmac
        index_dir=storage/"email-index-v1"
        key=bytes.fromhex(json.loads((index_dir/"key.json").read_text())["key"])
        def index_name(mailbox):
            return "email-"+hmac.new(key,("email:"+mailbox.lower()).encode(),hashlib.sha256).hexdigest()+".json"
        journal=index_dir/("email-change-"+draft+".json")
        change_record={"old":index_name(old_email),"new":index_name(new_email)}
        def private_record(path,value):
            path.write_text(json.dumps(value))
            path.chmod(0o600)
        private_record(journal,change_record)
        private_record(index_dir/change_record["new"],{"account":draft})
        identity_request("device_email_change_finish",proof,change_a)
        assert not journal.exists() and not (index_dir/change_record["old"]).exists()
        for bearer in (change_a,change_b):
            call("list",token=bearer,expected=401)
        identity_request("device_email_change_finish",proof,change_a,401)
        identity_request("email_device_login",{"email":old_email,"password":password,"token":os.urandom(32).hex()},expected=401)
        fresh=os.urandom(32).hex()
        identity_request("email_device_login",{"email":new_email,"password":password,"token":fresh})
        profile=json.loads(call("account_profile",token=fresh))
        assert profile["email"]==new_email and profile["displayName"]=="Željka Test" and profile["recoveryEnabled"]
        assert json.loads(record_path.read_text())["registrationConsent"]==consent
        call("session_logout","POST",fresh)
        assert json.loads(subprocess.check_output(migration_cli+["verify"],env=env,text=True))["consistent"]
        # Reconstruct interrupted post-commit cleanup. The journal permits
        # only removal of the obsolete, same-account HMAC index record.
        before=record_path.read_bytes()
        private_record(journal,change_record)
        private_record(index_dir/change_record["old"],{"account":draft})
        invalid=subprocess.run(migration_cli+["verify"],env=env,text=True,capture_output=True)
        assert invalid.returncode==2 and json.loads(invalid.stdout)["pendingEmailChanges"]==1
        assert json.loads(subprocess.check_output(migration_cli+["reconcile-changes"],env=env,text=True))=={"reconciled":1,"unresolved":0}
        assert record_path.read_bytes()==before and not journal.exists()
        assert not (index_dir/change_record["old"]).exists()
        assert json.loads(subprocess.check_output(migration_cli+["verify"],env=env,text=True))["consistent"]
        # Authenticated password changes revoke every scoped device session,
        # preserve independent recovery/primary access and invalidate pending reset.
        one=os.urandom(32).hex()
        two=os.urandom(32).hex()
        for bearer in (one,two):
            identity_request("email_device_login",{"email":new_email,"password":password,"token":bearer})
        # Simulate the persisted pending reset rather than bypassing the
        # real mailbox delivery cooldown in a timing-dependent test.
        pending_code=os.urandom(32).hex()
        pending_state=json.loads(record_path.read_text())
        pending_state["passwordReset"]={"hash":hashlib.sha256(pending_code.encode()).hexdigest(),"expires":int(time.time())+900,"attempts":0}
        private_record(record_path,pending_state)
        change_password={"password":password,"newPassword":"A new distinct Cloud password!","mfa":""}
        identity_request("device_password_change",change_password,modern_reset["token"],403)
        identity_request("device_password_change",dict(change_password,newPassword="short"),one,400)
        identity_request("device_password_change",dict(change_password,password="incorrect test password"),one,401)
        assert json.loads(identity_request("device_password_change",change_password,one))=={"updated":True,"signInRequired":True}
        for bearer in (one,two):
            call("list",token=bearer,expected=401)
        saved=json.loads(record_path.read_text())
        assert saved["registrationConsent"]==consent and saved["displayName"]=="Željka Test"
        assert "passwordReset" not in saved and "sessions" not in saved
        assert change_password["newPassword"] not in record_path.read_text()
        assert json.loads(call("account",token=modern_reset["token"]))["recoveryEnabled"]
        identity_request("email_password_reset_finish",{"email":new_email,"code":pending_code,"password":"Another reset password!","token":os.urandom(32).hex()},expected=401)
        identity_request("email_device_login",{"email":new_email,"password":password,"token":os.urandom(32).hex()},expected=401)
        fresh=os.urandom(32).hex()
        identity_request("email_device_login",{"email":new_email,"password":change_password["newPassword"],"token":fresh})
        call("session_logout","POST",fresh)
        # MFA-enabled account: a previously consumed code or no factor cannot
        # change the password; a fresh recovery code is consumed atomically.
        bearer=os.urandom(32).hex()
        login={"email":signup["email"],"password":mfa_reset["password"],"token":bearer}
        proof=json.loads(identity_request("email_device_login",login))
        identity_request("email_device_mfa",{"email":signup["email"],"challenge":proof["challenge"],"token":bearer,"mfa":setup["codes"][3]})
        change_mfa={"password":mfa_reset["password"],"newPassword":"A distinct new MFA password!","mfa":""}
        identity_request("device_password_change",change_mfa,bearer,401)
        identity_request("device_password_change",dict(change_mfa,mfa=setup["codes"][3]),bearer,401)
        identity_request("device_password_change",dict(change_mfa,mfa=setup["codes"][4]),bearer)
        call("list",token=bearer,expected=401)
        assert json.loads(call("account",token=mfa_reset["token"]))["mfaEnabled"]
        assert hashlib.sha256(setup["codes"][4].encode()).hexdigest() not in state_path.read_text()
    finally:
        server.terminate()
        server.wait(timeout=5)
print("Cloud lifecycle: authenticated upload/list/download/delete, quotas, same-size corruption rejection, account isolation, invitations, rotation, entitlement, resumable sync and interrupted deletion recovery PASS")
