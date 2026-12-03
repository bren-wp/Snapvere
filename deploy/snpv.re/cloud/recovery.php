<?php
// Snapvere by Brendigo
declare(strict_types=1);

// Recovery capabilities are independent from media bearer credentials.
// Only hashes are stored, and recovery is consumed in the same access
// record transaction that changes the active token.
function cloud_recovery_hash(array $access): ?string {
    if (!array_key_exists('recoveryHash',$access)) return null;
    $value=$access['recoveryHash'];
    if (!is_string($value) || !preg_match('/\A[0-9a-f]{64}\z/D',$value)) {
        throw new RuntimeException('Invalid recovery state');
    }
    return $value;
}
function cloud_recovery_body(): array {
    $raw=file_get_contents('php://input',false,null,0,513);
    if (!is_string($raw) || strlen($raw)>512) cloud_reply(400,['error'=>'Invalid recovery request']);
    try { $body=json_decode($raw,true,4,JSON_THROW_ON_ERROR); }
    catch (Throwable $error) { cloud_reply(400,['error'=>'Invalid recovery request']); }
    if (!is_array($body) || array_is_list($body)) cloud_reply(400,['error'=>'Invalid recovery request']);
    return $body;
}
function cloud_recovery_secret(mixed $value): string {
    if (!is_string($value) || !preg_match('/\A[0-9a-f]{64}\z/D',$value))
        cloud_reply(400,['error'=>'Invalid recovery request']);
    return hash('sha256',$value);
}
function cloud_recovery_setup(string $root,array $auth,array $access): never {
    if (!isset($access['hash'])) cloud_reply(409,['error'=>'Change access token before enabling recovery']);
    $body=cloud_recovery_body();
    $existing=cloud_recovery_hash($access);
    if ($existing!==null && !hash_equals($existing,cloud_recovery_secret($body['previous'] ?? null)))
        cloud_reply(401,['error'=>'Recovery authorization failed']);
    $next=cloud_recovery_secret($body['code'] ?? null);
    if (hash_equals($access['hash'],$next) || ($existing!==null && hash_equals($existing,$next))
        || file_exists($root.'/token-'.$next.'.json') || is_link($root.'/token-'.$next.'.json'))
        cloud_reply(409,['error'=>'Use a new independent recovery code']);
    unset($access['kind']);
    $access['recoveryHash']=$next;
    unset($access['identityPending']);
    cloud_write_access($auth['directory'],$access);
    cloud_reply(200,['updated'=>true]);
}
function cloud_recover(string $root): never {
    $body=cloud_recovery_body();
    $id=$body['account'] ?? '';
    $provided=cloud_recovery_secret($body['code'] ?? null);
    $token=cloud_recovery_secret($body['token'] ?? null);
    $replacement=cloud_recovery_secret($body['nextCode'] ?? null);
    if (!is_string($id) || !cloud_id($id)) cloud_reply(401,['error'=>'Recovery authorization failed']);
    $directory=$root.'/account-'.$id;
    if (is_link($directory) || !is_dir($directory) || (fileperms($directory)&0077)!==0)
        cloud_reply(401,['error'=>'Recovery authorization failed']);
    $lock=cloud_lock($directory);
    $state=cloud_read_access($directory);
    $existing=$state===null ? null : cloud_recovery_hash($state);
    if ($state===null || $state['suspended'] || $existing===null || !hash_equals($existing,$provided))
        cloud_reply(401,['error'=>'Recovery authorization failed']);
    if (count(array_unique([$state['hash'],$provided,$token,$replacement]))!==4)
        cloud_reply(409,['error'=>'Use new independent access and recovery codes']);
    foreach ([$token,$replacement] as $hash) {
        $path=$root.'/token-'.$hash.'.json';
        if (file_exists($path) || is_link($path)) cloud_reply(409,['error'=>'Use new independent access and recovery codes']);
    }
    if (cloud_mfa_record($state)!==null) {
        $state=cloud_mfa_budget($directory,$state);
        $verified=cloud_mfa_factor($id,$state,$body['mfa'] ?? null,time());
        if ($verified===null) cloud_reply(401,['error'=>'Recovery authorization failed']);
        $state=$verified;
        unset($state['mfaBudget']);
    }
    // Reserve the token first. If interrupted before atomic publication,
    // the previous recovery code remains usable with another fresh token.
    cloud_write_json($root.'/token-'.$token.'.json',['account'=>$id,'quota'=>$state['quota'],'kind'=>'managed']);
    $state['hash']=$token;
    $state['recoveryHash']=$replacement;
    unset($state['identityPending'],$state['sessions'],$state['passwordReset']);
    cloud_write_access($directory,$state);
    // Previous bearer and recovery code no longer authorize any request.
    // The client already saved both new secrets, including if response is lost.
    cloud_reply(200,['updated'=>true]);
}
