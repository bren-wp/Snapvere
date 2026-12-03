<?php
// Snapvere by Brendigo
declare(strict_types=1);

// An account-scoped verified email/password identity is optional. No global
// email index or changes to existing bearer-only accounts are required.
function cloud_identity_mailbox(mixed $value): bool {
    // Limit to ordinary single-mailbox addresses; reject quoted local parts,
    // address lists, display names, comments and header delimiters.
    return is_string($value) && strlen($value)<=254
        && preg_match('/\A[A-Za-z0-9.!#$%&\'*+\/=?^_`{|}~-]+@[A-Za-z0-9.-]+\z/D',$value)===1
        && filter_var($value,FILTER_VALIDATE_EMAIL)!==false;
}
function cloud_identity_email(mixed $value): string {
    if (!cloud_identity_mailbox($value)) cloud_reply(400,['error'=>'Invalid email address']);
    // Preserve local-part case; normalize the DNS domain only.
    $at=strrpos($value,'@');
    return substr($value,0,$at+1).strtolower(substr($value,$at+1));
}
function cloud_identity_password(mixed $value): string {
    // Bound byte length to prevent silent truncation by bcrypt.
    if (!is_string($value) || strlen($value)<12 || strlen($value)>72 || str_contains($value,"\0"))
        cloud_reply(400,['error'=>'Password must contain 12–72 bytes']);
    return $value;
}
function cloud_identity_body(): array {
    $raw=file_get_contents('php://input',false,null,0,2049);
    if (!is_string($raw) || strlen($raw)>2048) cloud_reply(400,['error'=>'Invalid identity request']);
    try {$body=json_decode($raw,true,5,JSON_THROW_ON_ERROR);}
    catch (Throwable $error) {cloud_reply(400,['error'=>'Invalid identity request']);}
    if (!is_array($body) || array_is_list($body)) cloud_reply(400,['error'=>'Invalid identity request']);
    return $body;
}
function cloud_identity_mail_config(): ?string {
    $from=getenv('SNAPVERE_CLOUD_MAIL_FROM');
    if (!cloud_identity_mailbox($from)) return null;
    return $from;
}
function cloud_identity_deliver(string $root,string $account,string $email,string $code,string $from,string $purpose='email verification'): bool {
    // The test transport can run only in an explicitly enabled loopback
    // PHP development server. Production never writes plaintext challenges.
    if (PHP_SAPI==='cli-server' && getenv('SNAPVERE_CLOUD_TEST_HTTP')==='1'
        && getenv('SNAPVERE_CLOUD_TEST_MAIL')==='1' && ($_SERVER['REMOTE_ADDR'] ?? '')==='127.0.0.1') {
        cloud_write_json($root.'/test-mail-'.bin2hex(random_bytes(16)).'.json',[
            'account'=>$account,'email'=>$email,'code'=>$code]);
        return true;
    }
    return mail($email,'Snapvere Cloud '.$purpose,
        "Your Snapvere Cloud ".$purpose." code:\n\n".$code."\n\nIt expires in 15 minutes. Enter it in Snapvere. If you did not request this, ignore this message.",
        ['From'=>$from,'Content-Type'=>'text/plain; charset=UTF-8']);
}
function cloud_identity_enroll(string $root,array $auth,array $access): never {
    $from=cloud_identity_mail_config();
    if ($from===null) cloud_reply(503,['error'=>'Email verification unavailable']);
    if (!isset($access['hash'])) cloud_reply(409,['error'=>'Activate or rotate account first']);
    if (isset($access['identity'])) cloud_reply(409,['error'=>'Email identity already configured']);
    $body=cloud_identity_body();
    // Require independent recovery proof before adding another login method.
    $recovery=cloud_recovery_hash($access);
    if ($recovery===null) cloud_reply(409,['error'=>'Configure account recovery first']);
    if (!hash_equals($recovery,cloud_recovery_secret($body['recovery'] ?? null)))
        cloud_reply(401,['error'=>'Identity authorization failed']);
    $email=cloud_identity_email($body['email'] ?? null);
    $password=cloud_identity_password($body['password'] ?? null);
    $now=time();
    $budget=$access['identityMailBudget'] ?? ['start'=>$now,'count'=>0,'last'=>0];
    if (!is_array($budget) || !is_int($budget['start'] ?? null) || !is_int($budget['count'] ?? null)
        || !is_int($budget['last'] ?? null)) throw new RuntimeException('Invalid email budget');
    if ($budget['last']>$now-60) cloud_reply(429,['error'=>'Wait before requesting another code']);
    if ($budget['start']<=$now-3600) $budget=['start'=>$now,'count'=>0,'last'=>0];
    if ($budget['count']>=5) cloud_reply(429,['error'=>'Email verification rate limit']);
    $code=bin2hex(random_bytes(32));
    $hash=password_hash($password,PASSWORD_DEFAULT);
    if (!is_string($hash)) throw new RuntimeException('Password hashing failed');
    unset($access['kind']);
    $access['identityPending']=['email'=>$email,'passwordHash'=>$hash,'codeHash'=>hash('sha256',$code),'expires'=>$now+900];
    $access['identityMailBudget']=['start'=>$budget['start'],'count'=>$budget['count']+1,'last'=>$now];
    cloud_write_access($auth['directory'],$access);
    if (!cloud_identity_deliver($root,$auth['account'],$email,$code,$from)) {
        // Preserve the send budget even when delivery fails.
        unset($access['identityPending']);
        cloud_write_access($auth['directory'],$access);
        cloud_reply(503,['error'=>'Email delivery unavailable']);
    }
    cloud_reply(200,['sent'=>true]);
}
function cloud_identity_verify(array $auth,array $access): never {
    if (!isset($access['hash']) || isset($access['identity'])) cloud_reply(409,['error'=>'Identity verification unavailable']);
    $body=cloud_identity_body();
    $pending=$access['identityPending'] ?? null;
    $code=cloud_recovery_secret($body['code'] ?? null);
    if (!is_array($pending) || !is_int($pending['expires'] ?? null) || $pending['expires']<time()
        || !is_string($pending['codeHash'] ?? null) || !hash_equals($pending['codeHash'],$code))
        cloud_reply(401,['error'=>'Verification failed']);
    if (!is_string($pending['email'] ?? null) || !is_string($pending['passwordHash'] ?? null))
        throw new RuntimeException('Invalid identity state');
    cloud_email_index_claim(dirname($auth['directory']),$pending['email'],$auth['account']);
    unset($access['kind'],$access['identityPending']);
    $access['identity']=['email'=>$pending['email'],'passwordHash'=>$pending['passwordHash'],'verifiedAt'=>time()];
    cloud_write_access($auth['directory'],$access);
    cloud_reply(200,['verified'=>true]);
}
function cloud_identity_login(string $root,bool $device=false): never {
    $body=cloud_identity_body();
    $id=$body['account'] ?? '';
    $email=cloud_identity_email($body['email'] ?? null);
    $password=cloud_identity_password($body['password'] ?? null);
    $next=cloud_recovery_secret($body['token'] ?? null);
    if (!is_string($id) || !cloud_id($id)) cloud_reply(401,['error'=>'Sign-in failed']);
    $dir=$root.'/account-'.$id;
    if (is_link($dir) || !is_dir($dir) || (fileperms($dir)&0077)!==0) cloud_reply(401,['error'=>'Sign-in failed']);
    $lock=cloud_lock($dir);
    $access=cloud_read_access($dir);
    $identity=$access['identity'] ?? null;
    if ($access===null || $access['suspended'] || !is_array($identity)
        || !is_string($identity['email'] ?? null) || !is_string($identity['passwordHash'] ?? null)
        || !is_int($identity['verifiedAt'] ?? null)) cloud_reply(401,['error'=>'Sign-in failed']);
    $now=time();
    $budget=$access['identityLoginBudget'] ?? ['start'=>$now,'count'=>0];
    if (!is_array($budget) || !is_int($budget['start'] ?? null) || !is_int($budget['count'] ?? null))
        throw new RuntimeException('Invalid sign-in budget');
    if ($budget['start']<=$now-900) $budget=['start'=>$now,'count'=>0];
    if ($budget['count']>=5) cloud_reply(429,['error'=>'Sign-in temporarily unavailable']);
    $budget['count']++;
    $access['identityLoginBudget']=$budget;
    // Persist the attempt before expensive verification, including on failure.
    cloud_write_access($dir,$access);
    $valid=password_verify($password,$identity['passwordHash']);
    if (!$valid || !hash_equals($identity['email'],$email)) cloud_reply(401,['error'=>'Sign-in failed']);
    $path=$root.'/token-'.$next.'.json';
    if (hash_equals($access['hash'],$next)
        || (isset($access['recoveryHash']) && hash_equals($access['recoveryHash'],$next))
        || file_exists($path) || is_link($path)) cloud_reply(409,['error'=>'Use a fresh independent access token']);
    $verified=cloud_mfa_factor($id,$access,$body['mfa'] ?? null,time());
    if ($verified===null) cloud_reply(401,['error'=>'Sign-in failed']);
    $access=$verified;
    if ($device) cloud_session_issue($root,$dir,$id,$access,$next);
    cloud_write_json($path,['account'=>$id,'quota'=>$access['quota'],'kind'=>'managed']);
    $access['hash']=$next;
    unset($access['identityLoginBudget'],$access['identityPending'],$access['sessions'],$access['passwordReset']);
    if (password_needs_rehash($identity['passwordHash'],PASSWORD_DEFAULT))
        $access['identity']['passwordHash']=password_hash($password,PASSWORD_DEFAULT);
    cloud_write_access($dir,$access);
    cloud_reply(200,['updated'=>true]);
}
