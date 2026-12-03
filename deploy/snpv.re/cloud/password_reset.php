<?php
// Snapvere by Brendigo
declare(strict_types=1);

// Reset only an already verified mailbox. Request responses do not confirm
// account existence or delivery. Account lock serializes reset/rotation.
function cloud_reset_account(string $root,array $body): ?array {
    $id=$body['account'] ?? '';
    $email=cloud_identity_email($body['email'] ?? null);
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
function cloud_password_reset_request(string $root): never {
    $from=cloud_identity_mail_config();
    if ($from===null) cloud_reply(503,['error'=>'Email recovery unavailable']);
    $context=cloud_reset_account($root,cloud_identity_body());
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
    $state['passwordReset']=['hash'=>hash('sha256',$code),'expires'=>$now+900,'attempts'=>0];
    $state['resetMailBudget']=['start'=>$budget['start'],'last'=>$now,'count'=>$budget['count']+1];
    cloud_write_access($context['dir'],$state);
    if (!cloud_identity_deliver($root,$context['id'],$state['identity']['email'],$code,$from,'password reset')) {
        unset($state['passwordReset']);
        cloud_write_access($context['dir'],$state);
    }
    cloud_reply(200,['sent'=>true]);
}
function cloud_password_reset_finish(string $root): never {
    $body=cloud_identity_body();
    $code=cloud_recovery_secret($body['code'] ?? null);
    $next=cloud_recovery_secret($body['token'] ?? null);
    $password=cloud_identity_password($body['password'] ?? null);
    $context=cloud_reset_account($root,$body);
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
    $path=$root.'/token-'.$next.'.json';
    if (hash_equals($state['hash'],$next) || hash_equals($code,$next)
        || (isset($state['recoveryHash']) && hash_equals($state['recoveryHash'],$next))
        || file_exists($path) || is_link($path)) cloud_reply(409,['error'=>'Use a fresh independent access token']);
    $verified=cloud_mfa_factor($context['id'],$state,$body['mfa'] ?? null,time());
    if ($verified===null) {
        $state['passwordReset']['attempts']++;
        cloud_write_access($context['dir'],$state);
        cloud_reply(401,['error'=>'Recovery failed']);
    }
    $state=$verified;
    $hash=password_hash($password,PASSWORD_DEFAULT);
    if (!is_string($hash)) throw new RuntimeException('Password hashing failed');
    cloud_write_json($path,['account'=>$context['id'],'quota'=>$state['quota'],'kind'=>'managed']);
    $state['hash']=$next;
    $state['identity']['passwordHash']=$hash;
    // Preserve independent saved-code recovery, media and billing; revoke
    // all previous bearer credentials and consume the email challenge.
    unset($state['passwordReset'],$state['identityPending'],$state['identityLoginBudget'],$state['sessions']);
    cloud_write_access($context['dir'],$state);
    cloud_reply(200,['updated'=>true]);
}
