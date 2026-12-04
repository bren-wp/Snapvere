<?php
// Snapvere by Brendigo
declare(strict_types=1);

// Optional authenticator MFA. The operator key is never stored in the account
// directory; existing enabled accounts fail closed if the key is unavailable.
function cloud_mfa_key(): ?string {
    $raw=getenv('SNAPVERE_CLOUD_MFA_KEY');
    if (!is_string($raw)||!preg_match('/\A[0-9a-f]{64}\z/D',$raw)
        || !function_exists('openssl_encrypt')||!function_exists('openssl_decrypt')) return null;
    return hex2bin($raw);
}
function cloud_mfa_base32(string $bytes): string {
    $alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    $out=''; $buffer=0; $bits=0;
    foreach (str_split($bytes) as $byte) {
        $buffer=($buffer<<8)|ord($byte); $bits+=8;
        while ($bits>=5) {
            $bits-=5; $out.=$alphabet[($buffer>>$bits)&31];
        }
        $buffer&=(1<<$bits)-1;
    }
    if ($bits) $out.=$alphabet[($buffer<<(5-$bits))&31];
    return $out;
}
function cloud_mfa_totp(string $secret,int $step): string {
    $digest=hash_hmac('sha1',pack('N2',intdiv($step,4294967296),$step%4294967296),$secret,true);
    $offset=ord($digest[19])&15;
    $value=unpack('N',substr($digest,$offset,4))[1]&0x7fffffff;
    return str_pad((string)($value%1000000),6,'0',STR_PAD_LEFT);
}
function cloud_mfa_seal(string $account,string $secret): array {
    $key=cloud_mfa_key();
    if ($key===null) throw new RuntimeException('MFA key unavailable');
    $iv=random_bytes(12);
    $cipher=openssl_encrypt($secret,'aes-256-gcm',$key,OPENSSL_RAW_DATA,$iv,$tag,'snapvere-mfa-v1:'.$account,16);
    if (!is_string($cipher)||strlen($cipher)!==20||strlen($tag)!==16) throw new RuntimeException('MFA seal failed');
    return ['iv'=>bin2hex($iv),'cipher'=>bin2hex($cipher),'tag'=>bin2hex($tag)];
}
function cloud_mfa_open(string $account,array $record): string {
    $key=cloud_mfa_key();
    if ($key===null) throw new RuntimeException('MFA key unavailable');
    foreach (['iv'=>24,'cipher'=>40,'tag'=>32] as $field=>$length) {
        if (!is_string($record[$field] ?? null)||strlen($record[$field])!==$length
            || !ctype_xdigit($record[$field])) throw new RuntimeException('Invalid MFA record');
    }
    $secret=openssl_decrypt(hex2bin($record['cipher']),'aes-256-gcm',$key,OPENSSL_RAW_DATA,
        hex2bin($record['iv']),hex2bin($record['tag']),'snapvere-mfa-v1:'.$account);
    if (!is_string($secret)||strlen($secret)!==20) throw new RuntimeException('MFA authentication failed');
    return $secret;
}
function cloud_mfa_record(array $state): ?array {
    if (!array_key_exists('mfa',$state)) return null;
    $record=$state['mfa'];
    if (!is_array($record)||!is_int($record['lastStep'] ?? null)||$record['lastStep']<0
        || !is_array($record['codes'] ?? null)||!array_is_list($record['codes'])||count($record['codes'])>8)
        throw new RuntimeException('Invalid MFA state');
    foreach ($record['codes'] as $hash)
        if (!is_string($hash)||!preg_match('/\A[0-9a-f]{64}\z/D',$hash)) throw new RuntimeException('Invalid MFA recovery code');
    return $record;
}
function cloud_mfa_factor(string $account,array $state,mixed $code,int $now): ?array {
    $record=cloud_mfa_record($state);
    if ($record===null) return $state;
    $secret=cloud_mfa_open($account,$record);
    if (is_string($code)&&preg_match('/\A[0-9]{6}\z/D',$code)) {
        $step=intdiv($now,30);
        for ($at=$step-1;$at<=$step+1;$at++) {
            if ($at>$record['lastStep']&&hash_equals(cloud_mfa_totp($secret,$at),$code)) {
                $record['lastStep']=$at;
                $state['mfa']=$record;
                return $state;
            }
        }
    } elseif (is_string($code)&&preg_match('/\A[0-9a-f]{32}\z/D',$code)) {
        $hash=hash('sha256',$code);
        foreach ($record['codes'] as $index=>$stored) {
            if (hash_equals($stored,$hash)) {
                unset($record['codes'][$index]);
                $record['codes']=array_values($record['codes']);
                $state['mfa']=$record;
                return $state;
            }
        }
    }
    return null;
}
// Independent rate budget for authenticated security changes and recovery.
// Caller holds the same exclusive account lock.
function cloud_mfa_budget(string $directory,array $state): array {
    $now=time(); $budget=$state['mfaBudget'] ?? ['start'=>$now,'count'=>0];
    if (!is_array($budget)||!is_int($budget['start'] ?? null)||!is_int($budget['count'] ?? null)
        || $budget['count']<0) throw new RuntimeException('Invalid MFA budget');
    if ($budget['start']<=$now-900) $budget=['start'=>$now,'count'=>0];
    if ($budget['count']>=5) cloud_reply(429,['error'=>'Security operation temporarily unavailable']);
    $budget['count']++;
    $state['mfaBudget']=$budget;
    unset($state['kind']);
    cloud_write_access($directory,$state);
    return $state;
}
function cloud_mfa_password(array $state,mixed $value): bool {
    $identity=$state['identity'] ?? null;
    return is_array($identity)&&is_string($identity['passwordHash'] ?? null)
        && is_string($value)&&strlen($value)>=12&&strlen($value)<=72&&!str_contains($value,"\0")
        && password_verify($value,$identity['passwordHash']);
}
function cloud_mfa_begin(array $auth,array $state,?array $current=null): never {
    if (cloud_mfa_key()===null) cloud_reply(503,['error'=>'MFA unavailable']);
    if (cloud_mfa_record($state)!==null||!isset($state['identity'])||cloud_recovery_hash($state)===null)
        cloud_reply(409,['error'=>'Verified identity and independent recovery required']);
    $body=cloud_identity_body();
    $state=cloud_mfa_budget($auth['directory'],$state);
    if (!cloud_mfa_password($state,$body['password'] ?? null)
        || !hash_equals(cloud_recovery_hash($state),cloud_recovery_secret($body['recovery'] ?? null)))
        cloud_reply(401,['error'=>'Security authorization failed']);
    $secret=random_bytes(20); $codes=[];
    for ($i=0;$i<8;$i++) $codes[]=bin2hex(random_bytes(16));
    $state['mfaPending']=cloud_mfa_seal($auth['account'],$secret)+[
        'expires'=>time()+600,'codes'=>array_map(fn(string $code)=>hash('sha256',$code),$codes)];
    if ($current!==null) $state['mfaPending']['owner']=$current['id'];
    cloud_write_access($auth['directory'],$state);
    cloud_reply(200,['secret'=>cloud_mfa_base32($secret),'codes'=>$codes]);
}
function cloud_mfa_confirm(array $auth,array $state,?array $current=null): never {
    if (cloud_mfa_record($state)!==null) cloud_reply(409,['error'=>'MFA already enabled']);
    $body=cloud_identity_body();
    $pending=$state['mfaPending'] ?? null;
    if (!is_array($pending)||!is_int($pending['expires'] ?? null)||$pending['expires']<time()
        || ($pending['owner'] ?? null)!==($current['id'] ?? null)
        || ($body['saved'] ?? null)!==true) cloud_reply(409,['error'=>'Restart authenticator setup']);
    $state=cloud_mfa_budget($auth['directory'],$state);
    if ($current!==null&&!cloud_mfa_password($state,$body['password'] ?? null))
        cloud_reply(401,['error'=>'Security authorization failed']);
    unset($pending['expires'],$pending['owner']);
    $candidate=$state;
    $candidate['mfa']=$pending+['lastStep'=>0];
    // Activation must prove the authenticator, not a recovery code.
    $code=$body['code'] ?? null;
    if (!is_string($code)||!preg_match('/\A[0-9]{6}\z/D',$code)
        || ($next=cloud_mfa_factor($auth['account'],$candidate,$code,time()))===null)
        cloud_reply(401,['error'=>'Authenticator verification failed']);
    unset($next['mfaPending'],$next['mfaBudget'],$next['sessions'],$next['passwordReset'],$next['identityLoginBudget']);
    cloud_write_access($auth['directory'],$next);
    cloud_reply(200,['updated'=>true]);
}
function cloud_mfa_disable(array $auth,array $state): never {
    if (cloud_mfa_record($state)===null) cloud_reply(409,['error'=>'MFA not enabled']);
    $body=cloud_identity_body();
    $state=cloud_mfa_budget($auth['directory'],$state);
    if (!cloud_mfa_password($state,$body['password'] ?? null)
        || ($next=cloud_mfa_factor($auth['account'],$state,$body['mfa'] ?? null,time()))===null)
        cloud_reply(401,['error'=>'Security authorization failed']);
    unset($next['mfa'],$next['mfaPending'],$next['mfaBudget'],$next['sessions'],$next['passwordReset']);
    cloud_write_access($auth['directory'],$next);
    cloud_reply(200,['updated'=>true]);
}

// Device bearers never become primary credentials. These narrowly scoped
// changes require fresh proof within the same locked account transaction.
function cloud_device_security(string $root,array $auth,array $state,?array $current,string $action): never {
    if ($current===null||!isset($state['identity']))
        cloud_reply(403,['error'=>'Verified device session required']);
    if ($action==='device_mfa_begin') cloud_mfa_begin($auth,$state,$current);
    if ($action==='device_mfa_confirm') cloud_mfa_confirm($auth,$state,$current);
    if ($action==='device_mfa_disable') cloud_mfa_disable($auth,$state);
    $body=cloud_identity_body();
    if ($action==='device_recovery_setup'&&(cloud_recovery_hash($state)!==null||cloud_mfa_record($state)!==null))
        cloud_reply(409,['error'=>'Independent recovery already configured']);
    $state=cloud_mfa_budget($auth['directory'],$state);
    if (!cloud_mfa_password($state,$body['password'] ?? null)
        ||($next=cloud_mfa_factor($auth['account'],$state,$body['mfa'] ?? null,time()))===null)
        cloud_reply(401,['error'=>'Security authorization failed']);
    if ($action==='device_recovery_setup') {
        $hash=cloud_recovery_secret($body['code'] ?? null);
        cloud_email_token_available($root,$next,$hash);
        $next['recoveryHash']=$hash;
        unset($next['identityPending']);
    } elseif ($action==='device_session_revoke') {
        $id=$body['id'] ?? null;
        if (!is_string($id)||!cloud_id($id)||$id===$current['id'])
            cloud_reply(400,['error'=>'Invalid session']);
        $items=cloud_sessions($next);
        if (!in_array($id,array_column($items,'id'),true))
            cloud_reply(404,['error'=>'Session unavailable']);
        $next['sessions']=array_values(array_filter($items,fn(array $item)=>$item['id']!==$id));
    } elseif ($action==='device_mfa_regenerate') {
        if (cloud_mfa_record($next)===null) cloud_reply(409,['error'=>'MFA not enabled']);
        $codes=[];
        for ($i=0;$i<8;$i++) $codes[]=bin2hex(random_bytes(16));
        $next['mfa']['codes']=array_map(fn(string $code)=>hash('sha256',$code),$codes);
        unset($next['mfaBudget'],$next['mfaPending'],$next['emailLoginChallenge'],$next['emailResetChallenge']);
        cloud_write_access($auth['directory'],$next);
        cloud_reply(200,['codes'=>$codes]);
    } else cloud_reply(405,['error'=>'Unsupported request']);
    unset($next['mfaBudget']);
    cloud_write_access($auth['directory'],$next);
    cloud_reply(200,['updated'=>true]);
}
