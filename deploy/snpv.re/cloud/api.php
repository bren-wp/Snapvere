<?php
// Snapvere by Brendigo
declare(strict_types=1);
require __DIR__.'/core.php';
require __DIR__.'/accounts.php';
require __DIR__.'/sync.php';
require __DIR__.'/billing.php';
require __DIR__.'/recovery.php';
require __DIR__.'/identity.php';
require __DIR__.'/links.php';
require __DIR__.'/sessions.php';
require __DIR__.'/password_reset.php';
require __DIR__.'/registration.php';
require __DIR__.'/trash.php';
require __DIR__.'/mfa.php';
require __DIR__.'/email_identity.php';
cloud_headers();
if (!cloud_tls()) cloud_reply(403, ['error'=>'HTTPS required']);
$origin = $_SERVER['HTTP_ORIGIN'] ?? '';
$desktop = in_array($origin, ['http://tauri.localhost','https://tauri.localhost','tauri://localhost'], true);
if ($desktop) {
    header('Access-Control-Allow-Origin: '.$origin);
    header('Vary: Origin');
}
if (($_SERVER['REQUEST_METHOD'] ?? '') === 'OPTIONS') {
    if (!$desktop || !in_array($_SERVER['HTTP_ACCESS_CONTROL_REQUEST_METHOD'] ?? '', ['GET','POST','PUT','DELETE'], true))
        cloud_reply(403, ['error'=>'Origin unavailable']);
    header('Access-Control-Allow-Methods: GET, POST, PUT, DELETE');
    header('Access-Control-Allow-Headers: Authorization, Content-Type, X-Sync-Offset');
    http_response_code(204); exit;
}
if ($origin !== '' && $origin !== 'https://snpv.re' && !$desktop) cloud_reply(403, ['error'=>'Origin unavailable']);
try { $root = cloud_root(); } catch (Throwable $error) { cloud_reply(503, ['error'=>'Cloud unavailable']); }
try {
    $action = $_GET['action'] ?? '';
    $id = $_GET['id'] ?? '';
    $method = $_SERVER['REQUEST_METHOD'] ?? '';
    if (!is_string($action) || !is_string($id)) cloud_reply(400, ['error'=>'Invalid request']);
    if (in_array($action,['identity_verify','registration_finish','email_registration_finish','device_email_change_start','device_email_change_finish'],true) && $method==='POST')
        $identityIndexLock=cloud_email_index_lock($root);
    if (in_array($action,['email_device_login','email_device_mfa'],true)) {
        if ($method!=='POST') cloud_reply(405,['error'=>'Unsupported request']);
        if ($action==='email_device_login') cloud_email_device_login($root);
        cloud_email_device_mfa($root);
    }
    if ($action==='recover') {
        if ($method!=='POST') cloud_reply(405,['error'=>'Unsupported request']);
        cloud_recover($root);
    }
    if (in_array($action,['identity_login','device_login'],true)) {
        if ($method!=='POST') cloud_reply(405,['error'=>'Unsupported request']);
        cloud_identity_login($root,$action==='device_login');
    }
    if (in_array($action,['email_password_reset_request','email_password_reset_finish','email_password_reset_mfa'],true)) {
        if ($method!=='POST') cloud_reply(405,['error'=>'Unsupported request']);
        if ($action==='email_password_reset_request') cloud_password_reset_request($root,true);
        if ($action==='email_password_reset_finish') cloud_password_reset_finish($root,true);
        cloud_password_reset_mfa($root);
    }
    if (in_array($action,['password_reset_request','password_reset_finish'],true)) {
        if ($method!=='POST') cloud_reply(405,['error'=>'Unsupported request']);
        if ($action==='password_reset_request') cloud_password_reset_request($root);
        cloud_password_reset_finish($root);
    }
    if ($action==='registration_policy' && $method==='POST')
        cloud_reply(200,cloud_registration_policy_required($root));
    if (in_array($action,['email_registration_start','email_registration_finish'],true)) {
        if ($method!=='POST') cloud_reply(405,['error'=>'Unsupported request']);
        if ($action==='email_registration_start') cloud_registration_start_modern($root);
        cloud_registration_finish($root,true);
    }
    if ($action==='registration_status' && $method==='GET')
        cloud_reply(200,['available'=>cloud_registration_quota()!==null]);
    if (in_array($action,['registration_start','registration_finish'],true)) {
        if ($method!=='POST') cloud_reply(405,['error'=>'Unsupported request']);
        if ($action==='registration_start') cloud_registration_start($root);
        cloud_registration_finish($root);
    }
    $auth = cloud_lookup($root);
    $directory = $auth['directory'];
    $lock = cloud_lock($directory);
    // Resolve access under the account lock; a waiting request cannot
    // continue using a token that was rotated or suspended meanwhile.
    $access = cloud_access($auth);
    if ($action === 'activate' && $method === 'POST') cloud_activate($root, $auth, $access);
    if ($access['kind'] !== 'active') cloud_reply(401, ['error'=>'Account activation required']);
    $current=cloud_session_current($access,$auth);
    if (in_array($action,['device_recovery_setup','device_mfa_begin','device_mfa_confirm','device_mfa_disable','device_mfa_regenerate','device_session_revoke'],true)) {
        if ($method!=='POST') cloud_reply(405,['error'=>'Unsupported request']);
        cloud_device_security($root,$auth,$access,$current,$action);
    }
    // A device bearer alone cannot access invoices or create a payment session.
    // Proof is checked and any one-time MFA factor consumed under the account
    // lock before contacting Stripe; no elevation token is issued.
    if (in_array($action,['device_billing_status','device_billing_refresh','device_billing_checkout','device_billing_portal'],true)) {
        if ($method!=='POST') cloud_reply(405,['error'=>'Unsupported request']);
        if ($current===null||!isset($access['identity'])) cloud_reply(403,['error'=>'Verified device session required']);
        $body=cloud_identity_body();
        $access=cloud_mfa_budget($directory,$access);
        if (!cloud_mfa_password($access,$body['password'] ?? null)
            ||($next=cloud_mfa_factor($auth['account'],$access,$body['mfa'] ?? null,time()))===null)
            cloud_reply(401,['error'=>'Security authorization failed']);
        unset($next['mfaBudget'],$next['kind']);
        cloud_write_access($directory,$next);
        $billing=cloud_billing_config();
        if ($action!=='device_billing_status') {
            if ($billing===null) cloud_reply(503,['error'=>'Billing unavailable']);
            if ($action==='device_billing_checkout') {
                $plan=$body['plan'] ?? '';
                if (!is_string($plan)||($plan!==''&&!preg_match('/\A[a-z][a-z0-9_-]{0,31}\z/D',$plan))) cloud_reply(400,['error'=>'Invalid storage plan']);
                cloud_billing_checkout($billing,$auth,$plan);
            }
            if ($action==='device_billing_portal') cloud_billing_portal($billing,$auth);
            $next=cloud_billing_reconcile($billing,$directory,$auth['account'],$next);
        }
        cloud_reply(200,[
            'account'=>$auth['account'],'deviceSession'=>true,'quota'=>$next['quota'],'expires'=>$next['expires'],
            'uploadAllowed'=>cloud_upload_allowed($next),'billingAvailable'=>$billing!==null,
            'hasSubscription'=>isset($next['billing']['subscription']),'billingSummary'=>cloud_billing_summary($next),
            'billingMode'=>$billing===null?null:($billing['live']?'live':'test'),
            'billingPlans'=>$billing===null?[]:cloud_billing_public_plans($billing)
        ]);
    }
    if (in_array($action,['device_email_change_start','device_email_change_finish'],true)) {
        if ($method!=='POST') cloud_reply(405,['error'=>'Unsupported request']);
        if ($current===null||!isset($access['identity'])) cloud_reply(403,['error'=>'Verified device session required']);
        cloud_device_email_change($root,$auth,$access,$current,$action==='device_email_change_finish');
    }
    if ($action==='device_password_change') {
        if ($method!=='POST') cloud_reply(405,['error'=>'Unsupported request']);
        if ($current===null||!isset($access['identity'])) cloud_reply(403,['error'=>'Verified device session required']);
        cloud_device_password_change($auth,$access);
    }
    if ($action==='device_profile_update') {
        if ($method!=='POST') cloud_reply(405,['error'=>'Unsupported request']);
        if ($current===null||!isset($access['identity'])) cloud_reply(403,['error'=>'Verified device session required']);
        $body=cloud_identity_body();
        $name=$body['displayName'] ?? null;
        if (!cloud_display_name($name)) cloud_reply(400,['error'=>'Invalid display name']);
        $access=cloud_mfa_budget($directory,$access);
        if (!cloud_mfa_password($access,$body['password'] ?? null)
            ||($next=cloud_mfa_factor($auth['account'],$access,$body['mfa'] ?? null,time()))===null)
            cloud_reply(401,['error'=>'Security authorization failed']);
        if ($name==='') unset($next['displayName']);
        else $next['displayName']=$name;
        unset($next['mfaBudget'],$next['kind']);
        cloud_write_access($directory,$next);
        cloud_reply(200,['updated'=>true]);
    }
    if ($current!==null && !in_array($action,['account','account_profile','list','download','upload','sync_begin','sync_chunk','sync_finish','sync_abort','link_create','link_revoke','session_list','session_logout'],true))
        cloud_reply(403,['error'=>'Primary account access required']);
    if ($action==='session_list' && $method==='GET') cloud_session_list($access,$current);
    if ($action==='session_logout' && $method==='POST') {
        if ($current===null) cloud_reply(409,['error'=>'Not a device session']);
        cloud_session_revoke($auth,$access,$current['id'],$current);
    }
    if ($action==='session_revoke' && $method==='DELETE') {
        if (!isset($access['hash'])) cloud_reply(409,['error'=>'Managed account required']);
        cloud_session_revoke($auth,$access,$id,$current);
    }
    $billing = cloud_billing_config();
    if (in_array($action, ['billing_checkout','billing_portal','billing_refresh'],true)) {
        if ($method!=='POST') cloud_reply(405,['error'=>'Unsupported request']);
        if ($billing===null) cloud_reply(503,['error'=>'Billing unavailable']);
        if ($action==='billing_checkout') cloud_billing_checkout($billing,$auth,$id);
        if ($action==='billing_portal') cloud_billing_portal($billing,$auth);
        $managed=cloud_read_access($directory);
        if ($managed!==null) cloud_billing_reconcile($billing,$directory,$auth['account'],$managed);
        cloud_reply(200,['updated'=>true]);
    }
    $quota = $access['quota'];
    if ($action === 'account_profile' && $method === 'GET') {
        // Explicit read-only projection of the caller's own account. Never
        // return password hashes, bearer hashes, MFA secrets or recovery codes.
        $identity=$access['identity'] ?? null;
        $consent=$access['registrationConsent'] ?? null;
        $displayName=$access['displayName'] ?? '';
        if (!cloud_display_name($displayName)) throw new RuntimeException('Invalid display name');
        if ($identity!==null && (!is_array($identity)||!cloud_identity_mailbox($identity['email'] ?? null)
            ||!is_int($identity['verifiedAt'] ?? null)||$identity['verifiedAt']<1))
            throw new RuntimeException('Invalid verified identity');
        if ($consent!==null && (!is_array($consent)||!is_string($consent['version'] ?? null)
            ||!preg_match('/\A[A-Za-z0-9._-]{1,64}\z/D',$consent['version'])
            ||!is_string($consent['digest'] ?? null)||!preg_match('/\A[0-9a-f]{64}\z/D',$consent['digest'])
            ||!is_int($consent['acceptedAt'] ?? null)||$consent['acceptedAt']<1))
            throw new RuntimeException('Invalid consent record');
        cloud_reply(200,[
            'account'=>$auth['account'],
            'deviceSession'=>$current!==null,'sessionExpires'=>$current['expires'] ?? null,
            'email'=>$identity['email'] ?? null,'emailVerifiedAt'=>$identity['verifiedAt'] ?? null,'displayName'=>$displayName,
            'quota'=>$quota,'used'=>cloud_usage($directory),'uploadAllowed'=>cloud_upload_allowed($access),
            'hasSubscription'=>isset($access['billing']['subscription']),
            'mfaEnabled'=>cloud_mfa_record($access)!==null,'recoveryEnabled'=>cloud_recovery_hash($access)!==null,
            'consent'=>$consent===null ? null : ['version'=>$consent['version'],'acceptedAt'=>$consent['acceptedAt']]
        ]);
    }
    if ($action === 'account' && $method === 'GET') cloud_reply(200, [
        'account'=>$auth['account'], 'quota'=>$quota, 'expires'=>$access['expires'],
        'uploadAllowed'=>cloud_upload_allowed($access),
        'billingAvailable'=>$current===null && $billing!==null && isset($access['hash']),
        'billingMode'=>$current===null && $billing!==null ? ($billing['live'] ? 'live' : 'test') : null,
        'billingSummary'=>$current===null ? cloud_billing_summary($access) : null,
        'billingPlans'=>$current===null && $billing!==null ? cloud_billing_public_plans($billing) : [],
        'hasSubscription'=>isset($access['billing']['subscription']),
        'managed'=>isset($access['hash']), 'recoveryEnabled'=>cloud_recovery_hash($access)!==null,
        'deviceSession'=>$current!==null, 'sessionId'=>$current['id'] ?? null, 'sessionExpires'=>$current['expires'] ?? null,
        'mfaEnabled'=>cloud_mfa_record($access)!==null,
        'mfaAvailable'=>$current===null && cloud_mfa_key()!==null && isset($access['identity']) && cloud_recovery_hash($access)!==null,
        'emailVerified'=>isset($access['identity']), 'emailAvailable'=>cloud_identity_mail_config()!==null,
        'emailPending'=>isset($access['identityPending']) && $access['identityPending']['expires']>=time()
    ]);
    if ($action === 'mfa_begin' && $method === 'POST') cloud_mfa_begin($auth,$access);
    if ($action === 'mfa_confirm' && $method === 'POST') cloud_mfa_confirm($auth,$access);
    if ($action === 'mfa_disable' && $method === 'POST') cloud_mfa_disable($auth,$access);
    if ($action === 'rotate' && $method === 'POST') cloud_rotate($root, $auth, $access);
    if ($action === 'recovery_setup' && $method === 'POST') cloud_recovery_setup($root,$auth,$access);
    if ($action === 'identity_enroll' && $method === 'POST') cloud_identity_enroll($root,$auth,$access);
    if ($action === 'identity_verify' && $method === 'POST') cloud_identity_verify($auth,$access);
    if (in_array($action, ['upload','sync_begin','sync_chunk','sync_finish'], true) && !cloud_upload_allowed($access)) cloud_reply(403, ['error'=>'Storage entitlement inactive']);
    if ($action === 'sync_begin' && $method === 'POST') cloud_sync_begin($directory, $quota);
    if ($action === 'sync_chunk' && $method === 'PUT') cloud_sync_chunk($directory, $quota, $id);
    if ($action === 'sync_finish' && $method === 'POST') cloud_sync_finish($directory, $quota, $id);
    if ($action === 'sync_abort' && $method === 'DELETE') cloud_sync_abort($directory, $id);
    if ($action === 'link_create' && $method === 'POST') cloud_link_create($root,$auth,$access,$id);
    if ($action === 'link_revoke' && $method === 'DELETE') cloud_link_revoke($root,$auth,$id);
    if ($action === 'account_export' && $method === 'GET') cloud_account_export($auth,$access);
    if ($action === 'trash_list' && $method === 'GET') cloud_reply(200,cloud_catalog_page(cloud_trash_records($directory)));
    if ($action === 'trash_move' && $method === 'POST') cloud_trash_move($root,$auth,$id);
    if ($action === 'trash_restore' && $method === 'POST') cloud_trash_restore($directory,$id);
    if ($action === 'list' && $method === 'GET') cloud_list($directory, $quota);
    if ($action === 'upload' && $method === 'PUT') cloud_upload($directory, $quota);
    if ($action === 'download' && $method === 'GET') cloud_download($directory, $id);
    if ($action === 'delete' && $method === 'DELETE') {
        cloud_meta($directory,$id);
        // Revoke first, under the same lock, so reuploading identical
        // content with the same deterministic ID cannot revive old links.
        cloud_link_remove($root,$auth,$id);
        cloud_delete($directory,$id);
    }
    cloud_reply(405, ['error'=>'Unsupported request']);
} catch (Throwable $error) {
    // Do not expose paths, credentials or exception details to the browser.
    cloud_reply(500, ['error'=>'Cloud operation failed']);
}
