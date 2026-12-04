<?php
// Snapvere by Brendigo
declare(strict_types=1);

// Access records contain only token hashes. A single atomic account state
// is authoritative; old lookup records cannot reauthorize a rotated token.
function cloud_lookup(string $root): array {
    $header = $_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '';
    if (!preg_match('/\ABearer ([0-9a-f]{64})\z/D', $header, $match)) cloud_reply(401, ['error'=>'Unauthorized']);
    $hash = hash('sha256', $match[1]);
    $record = $root.'/token-'.$hash.'.json';
    if (!is_file($record) || is_link($record)) cloud_reply(401, ['error'=>'Unauthorized']);
    $data = cloud_json_file($record);
    $id = $data['account'] ?? '';
    $quota = $data['quota'] ?? null;
    if (!is_string($id) || !cloud_id($id) || !is_int($quota) || $quota < 1) throw new RuntimeException('Invalid account');
    $directory = $root.'/account-'.$id;
    if (!is_dir($directory) || is_link($directory) || (fileperms($directory)&0077)!==0) throw new RuntimeException('Account unavailable');
    return ['account'=>$id,'directory'=>$directory,'hash'=>$hash,'record'=>$data];
}
function cloud_lock(string $directory) {
    $path = $directory.'/lock';
    if (is_link($path)) throw new RuntimeException('Invalid account lock');
    $lock = fopen($path, 'c');
    if (!$lock || !flock($lock, LOCK_EX | LOCK_NB)) {
        if (PHP_SAPI === 'cli') throw new RuntimeException('Account busy');
        cloud_reply(409, ['error'=>'Account busy']);
    }
    return $lock;
}
function cloud_read_access(string $directory): ?array {
    $path = $directory.'/access.json';
    if (!file_exists($path) && !is_link($path)) return null;
    $state = cloud_json_file($path);
    if (!is_string($state['hash'] ?? null) || !preg_match('/\A[0-9a-f]{64}\z/D', $state['hash'])
        || !is_int($state['quota'] ?? null) || $state['quota'] < 1
        || !is_int($state['expires'] ?? null) || $state['expires'] < 0
        || !is_bool($state['suspended'] ?? null)) throw new RuntimeException('Invalid access state');
    return $state;
}
function cloud_access(array $auth): array {
    $state = cloud_read_access($auth['directory']);
    $record = $auth['record'];
    $kind = $record['kind'] ?? 'legacy';
    if ($state !== null) {
        if ($state['suspended']) cloud_reply(401, ['error'=>'Unauthorized']);
        if (($auth['record']['kind'] ?? '')==='session') {
            if (cloud_session_current($state,$auth)===null) cloud_reply(401,['error'=>'Unauthorized']);
        } elseif (!hash_equals($state['hash'],$auth['hash'])) cloud_reply(401,['error'=>'Unauthorized']);
        return $state + ['kind'=>'active'];
    }
    if ($kind === 'invite' && is_int($record['expires'] ?? null) && $record['expires'] >= time()) {
        $initial = $record['initialEntitlementExpires'] ?? 0;
        if (!is_int($initial) || $initial<0) throw new RuntimeException('Invalid invitation entitlement');
        return ['kind'=>'invite','quota'=>$record['quota'],'expires'=>$initial,'suspended'=>false];
    }
    if ($kind !== 'legacy') cloud_reply(401, ['error'=>'Unauthorized']);
    return ['kind'=>'active','quota'=>$record['quota'],'expires'=>0,'suspended'=>false];
}
function cloud_upload_allowed(array $access): bool {
    // A verified test payment must never authorize writes after switching to
    // live mode, or when the provider configuration has been removed.
    if (($access['billing']['paid'] ?? false) === true) {
        $mode=getenv('SNAPVERE_STRIPE_MODE');
        if (!in_array($mode,['test','live'],true)
            || ($access['billing']['live'] ?? null)!==($mode==='live')) return false;
    }
    return $access['expires'] === 0 || $access['expires'] >= time();
}
function cloud_write_access(string $directory, array $state): void {
    $temp = $directory.'/access-'.bin2hex(random_bytes(16)).'.tmp';
    cloud_write_json($temp, $state);
    if (is_link($directory.'/access.json') || !rename($temp, $directory.'/access.json')) {
        throw new RuntimeException('Access state publication failed');
    }
}
function cloud_next_token(): string {
    $raw = file_get_contents('php://input', false, null, 0, 257);
    if (!is_string($raw) || strlen($raw) > 256) cloud_reply(400, ['error'=>'Invalid token request']);
    try { $body = json_decode($raw, true, 4, JSON_THROW_ON_ERROR); }
    catch (Throwable $error) { cloud_reply(400, ['error'=>'Invalid token request']); }
    $token = is_array($body) ? ($body['token'] ?? '') : '';
    if (!is_string($token) || !preg_match('/\A[0-9a-f]{64}\z/D', $token)) cloud_reply(400, ['error'=>'Invalid new token']);
    return hash('sha256', $token);
}
function cloud_replace_token(string $root, array $auth, array $access): never {
    $hash = cloud_next_token();
    if (hash_equals($hash, $auth['hash']) || (isset($access['recoveryHash']) && hash_equals($access['recoveryHash'],$hash))) cloud_reply(400, ['error'=>'New independent token required']);
    $path = $root.'/token-'.$hash.'.json';
    // Never resurrect a previously reserved or revoked key. If interrupted
    // before publication, the previous access still works and a fresh key
    // can be generated; if publication succeeded, the saved new key works.
    if (file_exists($path) || is_link($path)) cloud_reply(409, ['error'=>'Token unavailable']);
    cloud_write_json($path, ['account'=>$auth['account'],'quota'=>$access['quota'],'kind'=>'managed']);
    $next = ['hash'=>$hash,'quota'=>$access['quota'],'expires'=>$access['expires'],'suspended'=>false];
    if (isset($access['billing'])) $next['billing']=$access['billing'];
    if (isset($access['operatorHistory'])) $next['operatorHistory']=$access['operatorHistory'];
    if (isset($access['recoveryHash'])) $next['recoveryHash']=$access['recoveryHash'];
    // Keep verified identity and rate limits; invalidate unfinished enrollment.
    foreach (['identity','identityMailBudget','identityLoginBudget','resetMailBudget','mfa','mfaBudget','registrationConsent','displayName'] as $key) {
        if (isset($access[$key])) $next[$key]=$access[$key];
    }
    cloud_write_access($auth['directory'], $next);
    // Do not remove historical lookup files: current state rejects old keys.
    // The caller already possesses the new token even if the response is lost.
    cloud_reply(200, ['updated'=>true]);
}
function cloud_activate(string $root, array $auth, array $access): never {
    if ($access['kind'] !== 'invite') cloud_reply(409, ['error'=>'Invitation unavailable']);
    cloud_replace_token($root, $auth, $access);
}
function cloud_rotate(string $root, array $auth, array $access): never {
    if ($access['kind'] !== 'active') cloud_reply(401, ['error'=>'Unauthorized']);
    cloud_replace_token($root, $auth, $access);
}

// Profile text cannot contain control characters, bidi overrides or markup.
// Empty text explicitly clears the optional display name.
function cloud_display_name(mixed $value): bool {
    return is_string($value)&&strlen($value)<=320
        &&$value===trim($value)&&preg_match("/\A[\p{L}\p{M}\p{N} .'\x{2019}\-]{0,80}\z/uD",$value)===1;
}
