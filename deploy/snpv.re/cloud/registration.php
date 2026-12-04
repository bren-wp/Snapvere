<?php
// Snapvere by Brendigo
declare(strict_types=1);

// Explicitly enabled public signup, with bounded private pending state.
// No account or media entitlement exists until mailbox proof is consumed.
function cloud_registration_quota(): ?int {
    if (getenv('SNAPVERE_CLOUD_PUBLIC_REGISTRATION')!=='1' || cloud_identity_mail_config()===null) return null;
    $quota=filter_var(getenv('SNAPVERE_CLOUD_REGISTRATION_QUOTA'),FILTER_VALIDATE_INT,
        ['options'=>['min_range'=>1,'max_range'=>1099511627776]]);
    return $quota===false ? null : $quota;
}
// An operator-approved private policy is the sole source of consent text.
// No default or placeholder policy can enable the modern registration API.
function cloud_registration_policy(string $root): ?array {
    $version=getenv('SNAPVERE_CLOUD_POLICY_VERSION');
    $path=$root.'/registration-policy.json';
    if (!is_string($version)||$version===''||(!file_exists($path)&&!is_link($path))) return null;
    if (is_link($path)||!is_file($path)||(fileperms($path)&0077)!==0)
        throw new RuntimeException('Invalid registration policy');
    $policy=cloud_json_file($path);
    if (!is_string($policy['version'] ?? null)||!preg_match('/\A[A-Za-z0-9._-]{1,64}\z/D',$policy['version'])
        ||!hash_equals($version,$policy['version'])||!is_string($policy['terms'] ?? null)
        ||!is_string($policy['privacy'] ?? null)||trim($policy['terms'])===''||trim($policy['privacy'])===''
        ||strlen($policy['terms'])+strlen($policy['privacy'])>12000)
        throw new RuntimeException('Invalid registration policy');
    $digest=hash('sha256',json_encode([$version,$policy['terms'],$policy['privacy']],JSON_THROW_ON_ERROR|JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES));
    return ['version'=>$version,'digest'=>$digest,'terms'=>$policy['terms'],'privacy'=>$policy['privacy']];
}
function cloud_registration_policy_required(string $root,?array $body=null): array {
    if (cloud_registration_quota()===null) cloud_reply(503,['error'=>'Registration unavailable']);
    cloud_email_index_required($root);
    $policy=cloud_registration_policy($root);
    if ($policy===null) cloud_reply(503,['error'=>'Registration unavailable']);
    if ($body!==null&&(($body['accepted'] ?? null)!=='yes'
        ||($body['policyVersion'] ?? null)!==$policy['version']
        ||($body['policyDigest'] ?? null)!==$policy['digest']))
        cloud_reply(409,['error'=>'Read the current registration policy']);
    return $policy;
}
function cloud_registration_password(mixed $value): string {
    $password=cloud_identity_password($value);
    // New registrations use a length-first rule. Existing password login is
    // unchanged. No claim of comprehensive breached-password screening.
    if (preg_match_all('/./us',$password)<15||preg_match('/\A(.{1,3})\1+\z/us',$password))
        cloud_reply(400,['error'=>'Choose a stronger password']);
    return $password;
}
function cloud_registration_lock(string $root) {
    $path=$root.'/registration.lock';
    if (is_link($path)) throw new RuntimeException('Invalid registration lock');
    $lock=fopen($path,'c');
    if (!$lock || !chmod($path,0600) || !flock($lock,LOCK_EX|LOCK_NB))
        cloud_reply(503,['error'=>'Registration temporarily unavailable']);
    return $lock;
}
function cloud_registration_state(string $root): array {
    $path=$root.'/registration.json';
    $now=time();
    $state=file_exists($path)||is_link($path) ? cloud_json_file($path) : ['window'=>$now,'sent'=>0,'pending'=>[]];
    if (!is_int($state['window'] ?? null) || !is_int($state['sent'] ?? null) || $state['sent']<0
        || !is_array($state['pending'] ?? null) || count($state['pending'])>20)
        throw new RuntimeException('Invalid registration state');
    foreach ($state['pending'] as $id=>$item) {
        if (!is_string($id) || !cloud_id($id) || !is_array($item)
            || !cloud_identity_mailbox($item['email'] ?? null)
            || !is_string($item['hash'] ?? null) || !preg_match('/\A[0-9a-f]{64}\z/D',$item['hash'])
            || !is_int($item['expires'] ?? null) || !is_int($item['attempts'] ?? null)
            || $item['attempts']<0 || $item['attempts']>5) throw new RuntimeException('Invalid pending registration');
        if (array_key_exists('policyVersion',$item)) {
            if (!is_string($item['policyVersion'])||!preg_match('/\A[A-Za-z0-9._-]{1,64}\z/D',$item['policyVersion'])
                ||!is_string($item['policyDigest'] ?? null)||!preg_match('/\A[0-9a-f]{64}\z/D',$item['policyDigest'])
                ||!is_int($item['acceptedAt'] ?? null)||$item['acceptedAt']<1
                ||!is_string($item['passwordHash'] ?? null)||!password_get_info($item['passwordHash'])['algo'])
                throw new RuntimeException('Invalid pending registration consent');
        }
        if ($item['expires']<$now) unset($state['pending'][$id]);
    }
    if ($state['window']<=$now-3600) {$state['window']=$now;$state['sent']=0;}
    return $state;
}
function cloud_registration_save(string $root,array $state): void {
    $target=$root.'/registration.json';
    $temp=$root.'/registration-'.bin2hex(random_bytes(16)).'.tmp';
    cloud_write_json($temp,$state);
    if (is_link($target)||!rename($temp,$target)) throw new RuntimeException('Registration publication failed');
}
function cloud_registration_start(string $root): never {
    if (cloud_registration_quota()===null) cloud_reply(503,['error'=>'Registration unavailable']);
    $body=cloud_identity_body();
    $email=cloud_identity_email($body['email'] ?? null);
    $id=$body['account'] ?? '';
    if (!is_string($id)||!cloud_id($id)) cloud_reply(400,['error'=>'Invalid registration']);
    $lock=cloud_registration_lock($root);
    $state=cloud_registration_state($root);
    if (file_exists($root.'/account-'.$id)||is_link($root.'/account-'.$id))
        cloud_reply(409,['error'=>'Use a fresh registration']);
    // A lost response must not trigger repeated mail or invalidate a valid code.
    // Retry with the same random ID and exact mailbox until its proof expires.
    if (isset($state['pending'][$id])) {
        if (!hash_equals($state['pending'][$id]['email'],$email))
            cloud_reply(409,['error'=>'Use a fresh registration']);
        if ($state['pending'][$id]['attempts']>=5)
            cloud_reply(429,['error'=>'Wait for previous verification to expire']);
        cloud_reply(200,['sent'=>true]);
    }
    // Existing legacy pending requests may finish, but new legacy signup
    // cannot bypass an explicitly activated registration policy.
    if (cloud_registration_policy($root)!==null) cloud_reply(409,['error'=>'Use the current registration flow']);
    if ($state['sent']>=20 || count($state['pending'])>=20) cloud_reply(429,['error'=>'Registration temporarily unavailable']);
    foreach ($state['pending'] as $item) {
        if (strcasecmp($item['email'],$email)===0) cloud_reply(429,['error'=>'Wait for previous verification to expire']);
    }
    $code=bin2hex(random_bytes(32));
    $state['pending'][$id]=['email'=>$email,'hash'=>hash('sha256',$code),'expires'=>time()+900,'attempts'=>0];
    $state['sent']++;
    cloud_registration_save($root,$state);
    if (!cloud_identity_deliver($root,$id,$email,$code,cloud_identity_mail_config(),'registration')) {
        unset($state['pending'][$id]);
        cloud_registration_save($root,$state);
        cloud_reply(503,['error'=>'Registration email unavailable']);
    }
    cloud_reply(200,['sent'=>true]);
}
function cloud_registration_start_modern(string $root): never {
    $body=cloud_identity_body();
    $policy=cloud_registration_policy_required($root,$body);
    $email=cloud_identity_email($body['email'] ?? null);
    $password=cloud_registration_password($body['password'] ?? null);
    cloud_email_rate(cloud_email_index_required($root),$email,'registration');
    $lock=cloud_registration_lock($root);
    $state=cloud_registration_state($root);
    foreach ($state['pending'] as $id=>$item) {
        if (!hash_equals(cloud_email_key($item['email']),cloud_email_key($email))) continue;
        // An interrupted client can recover the same draft with the same
        // password and exact policy. Do not send duplicate mail or expose a
        // pending registration identifier to someone with only its email.
        if (($item['policyVersion'] ?? null)===$policy['version']
            &&($item['policyDigest'] ?? null)===$policy['digest']
            &&password_verify($password,$item['passwordHash'])) {
            if ($item['attempts']>=5) cloud_reply(429,['error'=>'Registration temporarily unavailable']);
            cloud_reply(200,['sent'=>true,'registration'=>$id]);
        }
        cloud_reply(200,['sent'=>true,'registration'=>bin2hex(random_bytes(16))]);
    }
    if ($state['sent']>=20||count($state['pending'])>=20)
        cloud_reply(429,['error'=>'Registration temporarily unavailable']);
    $id=bin2hex(random_bytes(16));
    if (file_exists($root.'/account-'.$id)||is_link($root.'/account-'.$id)
        ||file_exists($root.'/registration-stage-'.$id)||is_link($root.'/registration-stage-'.$id))
        throw new RuntimeException('Registration identifier collision');
    $code=bin2hex(random_bytes(32));
    $hash=password_hash($password,PASSWORD_DEFAULT);
    if (!is_string($hash)) throw new RuntimeException('Password hashing failed');
    $now=time();
    $state['pending'][$id]=['email'=>$email,'hash'=>hash('sha256',$code),'expires'=>$now+900,'attempts'=>0,
        'passwordHash'=>$hash,'policyVersion'=>$policy['version'],'policyDigest'=>$policy['digest'],'acceptedAt'=>$now];
    $state['sent']++;
    cloud_registration_save($root,$state);
    if (!cloud_identity_deliver($root,$id,$email,$code,cloud_identity_mail_config(),'registration')) {
        unset($state['pending'][$id]);
        cloud_registration_save($root,$state);
        cloud_reply(503,['error'=>'Registration email unavailable']);
    }
    cloud_reply(200,['sent'=>true,'registration'=>$id]);
}
// A completion receipt can acknowledge only the exact original request.
// It never issues another token, consumes another challenge or changes access.
function cloud_registration_receipt_matches(array $access,string $email,string $password,string $code,string $token): bool {
    $receipt=$access['registrationReceipt'] ?? null;
    $identity=$access['identity'] ?? null;
    return !$access['suspended'] && hash_equals($access['hash'],$token)
        && is_array($receipt) && is_int($receipt['expires'] ?? null) && $receipt['expires']>=time()
        && is_string($receipt['codeHash'] ?? null) && hash_equals($receipt['codeHash'],$code)
        && is_array($identity) && is_string($identity['email'] ?? null) && hash_equals($identity['email'],$email)
        && is_int($identity['verifiedAt'] ?? null) && is_string($identity['passwordHash'] ?? null)
        && password_verify($password,$identity['passwordHash']);
}
function cloud_registration_finish(string $root,bool $modern=false): never {
    $quota=cloud_registration_quota();
    if ($quota===null) cloud_reply(503,['error'=>'Registration unavailable']);
    $body=cloud_identity_body();
    $policy=$modern?cloud_registration_policy_required($root,$body):null;
    $email=cloud_identity_email($body['email'] ?? null);
    $password=$modern?cloud_registration_password($body['password'] ?? null):cloud_identity_password($body['password'] ?? null);
    if ($modern) cloud_email_rate(cloud_email_index_required($root),$email,'registration');
    $code=cloud_recovery_secret($body['code'] ?? null);
    $token=cloud_recovery_secret($body['token'] ?? null);
    $id=$body[$modern?'registration':'account'] ?? '';
    if (!is_string($id)||!cloud_id($id)) cloud_reply(400,['error'=>'Invalid registration']);
    $lock=cloud_registration_lock($root);
    $state=cloud_registration_state($root);
    $directory=$root.'/account-'.$id;
    $lookup=$root.'/token-'.$token.'.json';
    if (file_exists($directory)||is_link($directory)) {
        // Lost successful response: prove the same current token, password and
        // original short-lived challenge. Revocation/rotation cannot be undone.
        if (is_link($directory)||!is_dir($directory)||(fileperms($directory)&0077)!==0)
            cloud_reply(401,['error'=>'Verification failed']);
        $accountLock=cloud_lock($directory);
        $completed=cloud_read_access($directory);
        if ($completed===null) cloud_reply(401,['error'=>'Verification failed']);
        $consent=$completed['registrationConsent'] ?? null;
        if ($modern) {
            if (!is_array($consent)||($consent['version'] ?? null)!==$policy['version']
                ||($consent['digest'] ?? null)!==$policy['digest']
                ||!is_string($completed['identity']['email'] ?? null)
                ||!hash_equals(cloud_email_key($completed['identity']['email']),cloud_email_key($email)))
                cloud_reply(401,['error'=>'Verification failed']);
            $email=$completed['identity']['email'];
        } elseif ($consent!==null) cloud_reply(401,['error'=>'Verification failed']);
        if (!cloud_registration_receipt_matches($completed,$email,$password,$code,$token))
            cloud_reply(401,['error'=>'Verification failed']);
        if (isset($state['pending'][$id])) {
            unset($state['pending'][$id]);
            cloud_registration_save($root,$state);
        }
        cloud_reply(200,['updated'=>true]);
    }
    $pending=$state['pending'][$id] ?? null;
    if ($pending===null||$pending['attempts']>=5||isset($pending['policyVersion'])!==$modern
        ||!hash_equals($modern?cloud_email_key($pending['email']):$pending['email'],$modern?cloud_email_key($email):$email))
        cloud_reply(401,['error'=>'Verification failed']);
    if ($modern&&(($pending['policyVersion']!==$policy['version'])||($pending['policyDigest']!==$policy['digest'])))
        cloud_reply(409,['error'=>'Read the current registration policy']);
    $email=$pending['email']; // retain the actual verified mailbox spelling
    if (!hash_equals($pending['hash'],$code)||($modern&&!password_verify($password,$pending['passwordHash']))) {
        $state['pending'][$id]['attempts']++;
        cloud_registration_save($root,$state);
        cloud_reply(401,['error'=>'Verification failed']);
    }
    if (hash_equals($code,$token)) cloud_reply(409,['error'=>'Use fresh independent credentials']);
    // Registration lock serializes the deterministic private staging directory.
    // The pending proof remains until atomic publication of the account.
    $stage=$root.'/registration-stage-'.$id;
    if (is_link($stage)||is_link($lookup)) cloud_reply(409,['error'=>'Use fresh independent credentials']);
    if (!file_exists($stage)) {
        if (file_exists($lookup)) cloud_reply(409,['error'=>'Use fresh independent credentials']);
        if (!mkdir($stage,0700)) throw new RuntimeException('Registration staging failed');
    }
    if (!is_dir($stage)||(fileperms($stage)&0077)!==0) throw new RuntimeException('Invalid registration staging');
    $staged=cloud_read_access($stage);
    if ($staged===null) {
        if (file_exists($lookup)) cloud_reply(409,['error'=>'Use fresh independent credentials']);
        $hash=password_hash($password,PASSWORD_DEFAULT);
        if (!is_string($hash)) throw new RuntimeException('Password hashing failed');
        $staged=['hash'=>$token,'quota'=>$quota,'expires'=>1,'suspended'=>false,
            'identity'=>['email'=>$email,'passwordHash'=>$hash,'verifiedAt'=>time()],
            'registrationReceipt'=>['codeHash'=>$code,'expires'=>$pending['expires']]];
        if ($modern) $staged['registrationConsent']=['version'=>$policy['version'],'digest'=>$policy['digest'],'acceptedAt'=>$pending['acceptedAt']];
        cloud_write_access($stage,$staged);
    } else {
        $stagedConsent=$staged['registrationConsent'] ?? null;
        if ($staged['quota']!==$quota||($modern
            ? $stagedConsent!==['version'=>$policy['version'],'digest'=>$policy['digest'],'acceptedAt'=>$pending['acceptedAt']]
            : $stagedConsent!==null)
            ||!cloud_registration_receipt_matches($staged,$email,$password,$code,$modern?$staged['hash']:$token))
            cloud_reply(409,['error'=>'Use fresh independent credentials']);
        if ($modern&&!hash_equals($staged['hash'],$token)) {
            // The account is not published. Rebind only after proving the
            // original mailbox, password, code and exact accepted policy.
            // Old reserved lookups remain unauthorized by the new hash.
            if (file_exists($lookup)||is_link($lookup)) cloud_reply(409,['error'=>'Use fresh independent credentials']);
            $staged['hash']=$token;
            cloud_write_access($stage,$staged);
        }
    }
    cloud_email_index_claim($root,$email,$id);
    $expectedLookup=['account'=>$id,'quota'=>$quota,'kind'=>'managed'];
    if (file_exists($lookup)) {
        // Only a lookup already reserved by this exact staged registration
        // can be resumed. Never overwrite another credential.
        if (cloud_json_file($lookup)!==$expectedLookup) cloud_reply(409,['error'=>'Use fresh independent credentials']);
    } else {
        cloud_write_json($lookup,$expectedLookup);
    }
    if (file_exists($directory)||is_link($directory)||!rename($stage,$directory))
        throw new RuntimeException('Registration publication failed');
    unset($state['pending'][$id]);
    cloud_registration_save($root,$state);
    cloud_reply(201,['updated'=>true]);
}
