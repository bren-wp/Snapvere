<?php
// Snapvere by Brendigo
declare(strict_types=1);

// Reset only an already verified mailbox. Request responses do not confirm
// account existence or delivery. Account lock serializes reset/rotation.
function cloud_reset_account(string $root,array $body,bool $modern=false): ?array {
    $id=$body['account'] ?? '';
    $email=cloud_identity_email($body['email'] ?? null);
    if ($modern) {
        $index=cloud_email_index_required($root);
        cloud_email_rate($index,$email,'reset');
        return cloud_email_account($root,$index,$email);
    }
    if (!is_string($id) || !cloud_id($id)) cloud_reply(400,['error'=>'Invalid account ID']);
    $dir=$root.'/account-'.$id;
    if (is_link($dir) || !is_dir($dir) || (fileperms($dir)&0077)!==0) return null;
    // Keep the lock alive in the returned context until the request exits.
    $lock=cloud_lock($dir);
    $state=cloud_read_access($dir);
    $identity=$state['identity'] ?? null;
    if ($state===null || $state['suspended'] || !is_array($identity)
        || !is_string($identity['email'] ?? null) || !is_int($identity['verifiedAt'] ?? null)
        || !is_string($identity['passwordHash'] ?? null)
        || !hash_equals($identity['email'],$email)) return null;
    return ['id'=>$id,'dir'=>$dir,'state'=>$state,'lock'=>$lock];
}
function cloud_password_reset_request(string $root,bool $modern=false): never {
    $from=cloud_identity_mail_config();
    if ($from===null) cloud_reply(503,['error'=>'Email recovery unavailable']);
    $context=cloud_reset_account($root,cloud_identity_body(),$modern);
    if ($context===null) cloud_reply(200,['sent'=>true]);
    $state=$context['state'];
    $now=time();
    $budget=$state['resetMailBudget'] ?? ['start'=>$now,'last'=>0,'count'=>0];
    if (!is_array($budget) || !is_int($budget['start'] ?? null) || !is_int($budget['last'] ?? null)
        || !is_int($budget['count'] ?? null)) throw new RuntimeException('Invalid reset budget');
    if ($budget['start']<=$now-3600) $budget=['start'=>$now,'last'=>0,'count'=>0];
    // Do not invalidate an outstanding code during cooldown or quota exhaustion.
    if ($budget['last']>$now-60 || $budget['count']>=3) cloud_reply(200,['sent'=>true]);
    $code=bin2hex(random_bytes(32));
    unset($state['emailResetChallenge']);
    $state['passwordReset']=['hash'=>hash('sha256',$code),'expires'=>$now+900,'attempts'=>0];
    $state['resetMailBudget']=['start'=>$budget['start'],'last'=>$now,'count'=>$budget['count']+1];
    cloud_write_access($context['dir'],$state);
    if (!cloud_identity_deliver($root,$context['id'],$state['identity']['email'],$code,$from,'password reset')) {
        unset($state['passwordReset']);
        cloud_write_access($context['dir'],$state);
    }
    cloud_reply(200,['sent'=>true]);
}
function cloud_password_reset_finish(string $root,bool $modern=false): never {
    $body=cloud_identity_body();
    $code=cloud_recovery_secret($body['code'] ?? null);
    $next=cloud_recovery_secret($body['token'] ?? null);
    $password=$modern?cloud_registration_password($body['password'] ?? null):cloud_identity_password($body['password'] ?? null);
    $context=cloud_reset_account($root,$body,$modern);
    if ($context===null) cloud_reply(401,['error'=>'Recovery failed']);
    $state=$context['state'];
    $pending=$state['passwordReset'] ?? null;
    if (!is_array($pending) || !is_int($pending['expires'] ?? null) || $pending['expires']<time()
        || !is_int($pending['attempts'] ?? null) || $pending['attempts']>=5
        || !is_string($pending['hash'] ?? null)) cloud_reply(401,['error'=>'Recovery failed']);
    if (!hash_equals($pending['hash'],$code)) {
        $state['passwordReset']['attempts']++;
        cloud_write_access($context['dir'],$state);
        cloud_reply(401,['error'=>'Recovery failed']);
    }
    cloud_password_reset_token_available($root,$state,$code,$next);
    if ($modern&&cloud_mfa_record($state)!==null) {
        $challenge=bin2hex(random_bytes(32));
        $hash=password_hash($password,PASSWORD_DEFAULT);
        if (!is_string($hash)) throw new RuntimeException('Password hashing failed');
        $state['emailResetChallenge']=['hash'=>hash('sha256',$challenge),'tokenHash'=>$next,
            'codeHash'=>$code,'binding'=>cloud_email_binding($state),'passwordHash'=>$hash,
            'expires'=>min(time()+300,$pending['expires']),'attempts'=>0];
        cloud_write_access($context['dir'],$state);
        cloud_reply(200,['mfaRequired'=>true,'challenge'=>$challenge]);
    }
    $verified=cloud_mfa_factor($context['id'],$state,$body['mfa'] ?? null,time());
    if ($verified===null) {
        $state['passwordReset']['attempts']++;
        cloud_write_access($context['dir'],$state);
        cloud_reply(401,['error'=>'Recovery failed']);
    }
    $hash=password_hash($password,PASSWORD_DEFAULT);
    if (!is_string($hash)) throw new RuntimeException('Password hashing failed');
    cloud_password_reset_publish($root,$context,$verified,$next,$hash);
}
function cloud_password_reset_token_available(string $root,array $state,string $code,string $token): void {
    if (hash_equals($code,$token)) cloud_reply(409,['error'=>'Use a fresh independent access token']);
    cloud_email_token_available($root,$state,$token);
}
function cloud_password_reset_publish(string $root,array $context,array $state,string $token,string $passwordHash): never {
    cloud_write_json($root.'/token-'.$token.'.json',['account'=>$context['id'],'quota'=>$state['quota'],'kind'=>'managed']);
    $state['hash']=$token;
    $state['identity']['passwordHash']=$passwordHash;
    // Preserve independent recovery, consent, media and billing; consume
    // both reset proofs and revoke all prior primary and device credentials.
    unset($state['passwordReset'],$state['identityPending'],$state['identityLoginBudget'],$state['sessions'],
        $state['emailResetChallenge'],$state['emailLoginChallenge'],$state['registrationReceipt'],$state['emailChangePending']);
    cloud_write_access($context['dir'],$state);
    cloud_reply(200,['updated'=>true]);
}
function cloud_password_reset_mfa(string $root): never {
    $body=cloud_identity_body();
    $challenge=cloud_recovery_secret($body['challenge'] ?? null);
    $next=cloud_recovery_secret($body['token'] ?? null);
    $context=cloud_reset_account($root,$body,true);
    if ($context===null) cloud_reply(401,['error'=>'Recovery failed']);
    $state=$context['state'];
    $pending=$state['passwordReset'] ?? null;
    $proof=$state['emailResetChallenge'] ?? null;
    if (!is_array($pending)||!is_int($pending['expires'] ?? null)||$pending['expires']<time()
        ||!is_int($pending['attempts'] ?? null)||$pending['attempts']>=5||!is_string($pending['hash'] ?? null)
        ||!is_array($proof)||!is_int($proof['expires'] ?? null)||$proof['expires']<time()
        ||!is_int($proof['attempts'] ?? null)||$proof['attempts']>=5||$proof['attempts']<0
        ||!is_string($proof['hash'] ?? null)||!hash_equals($proof['hash'],$challenge)
        ||!is_string($proof['tokenHash'] ?? null)||!hash_equals($proof['tokenHash'],$next)
        ||!is_string($proof['codeHash'] ?? null)||!hash_equals($pending['hash'],$proof['codeHash'])
        ||!is_string($proof['binding'] ?? null)||!hash_equals($proof['binding'],cloud_email_binding($state))
        ||!is_string($proof['passwordHash'] ?? null)||!password_get_info($proof['passwordHash'])['algo']
        ||cloud_mfa_record($state)===null) cloud_reply(401,['error'=>'Recovery failed']);
    cloud_password_reset_token_available($root,$state,$pending['hash'],$next);
    $verified=cloud_mfa_factor($context['id'],$state,$body['mfa'] ?? null,time());
    if ($verified===null) {
        $state['passwordReset']['attempts']++;
        $state['emailResetChallenge']['attempts']++;
        cloud_write_access($context['dir'],$state);
        cloud_reply(401,['error'=>'Recovery failed']);
    }
    cloud_password_reset_publish($root,$context,$verified,$next,$proof['passwordHash']);
}

// Authenticated change is separate from mailbox recovery. The device never
// receives a primary bearer; the independently saved primary/recovery keys
// remain valid. All device sessions and pending password-bound proofs expire.
function cloud_device_password_change(array $auth,array $state): never {
    $body=cloud_identity_body();
    $password=cloud_registration_password($body['newPassword'] ?? null);
    $directory=$auth['directory'];
    $state=cloud_mfa_budget($directory,$state);
    if (!cloud_mfa_password($state,$body['password'] ?? null)
        ||($next=cloud_mfa_factor($auth['account'],$state,$body['mfa'] ?? null,time()))===null)
        cloud_reply(401,['error'=>'Security authorization failed']);
    if (password_verify($password,$state['identity']['passwordHash']))
        cloud_reply(400,['error'=>'Choose a different password']);
    $hash=password_hash($password,PASSWORD_DEFAULT);
    if (!is_string($hash)) throw new RuntimeException('Password hashing failed');
    $next['identity']['passwordHash']=$hash;
    unset($next['kind'],$next['sessions'],$next['passwordReset'],$next['emailResetChallenge'],
        $next['emailLoginChallenge'],$next['emailChangePending'],$next['identityPending'],
        $next['registrationReceipt'],$next['mfaPending'],$next['mfaBudget']);
    cloud_write_access($directory,$next);
    cloud_reply(200,['updated'=>true,'signInRequired'=>true]);
}
