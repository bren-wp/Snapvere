<?php
// Snapvere by Brendigo
declare(strict_types=1);

// All identity creation/verification uses this root lock before account or
// registration locks. A migration publishes the complete private index once.
// Older deployments must be stopped before installing/migrating this version.
function cloud_email_index_lock(string $root) {
    $path=$root.'/email-index.lock';
    if (is_link($path)) throw new RuntimeException('Invalid identity lock');
    $lock=fopen($path,'c');
    if (!$lock || !chmod($path,0600) || !flock($lock,LOCK_EX|LOCK_NB))
        throw new RuntimeException('Identity index busy');
    return $lock;
}
function cloud_email_key(string $email): string {
    // Existing local-part case-sensitive accounts remain accessible via their
    // original ID. Case-folded collisions cannot select an arbitrary account.
    return strtolower($email);
}
function cloud_email_index(string $root): ?array {
    $dir=$root.'/email-index-v1';
    if (!file_exists($dir) && !is_link($dir)) return null;
    if (is_link($dir)||!is_dir($dir)||(fileperms($dir)&0077)!==0)
        throw new RuntimeException('Invalid identity index');
    $key=cloud_json_file($dir.'/key.json');
    if (!is_string($key['key'] ?? null)||!preg_match('/\A[0-9a-f]{64}\z/D',$key['key'])
        || !is_string($key['dummyHash'] ?? null)||!password_get_info($key['dummyHash'])['algo'])
        throw new RuntimeException('Invalid identity index key');
    return ['dir'=>$dir,'key'=>hex2bin($key['key']),'dummyHash'=>$key['dummyHash']];
}
function cloud_email_index_record_path(array $index,string $email): string {
    return $index['dir'].'/email-'.hash_hmac('sha256','email:'.cloud_email_key($email),$index['key']).'.json';
}
function cloud_email_index_record(array $index,string $email): ?array {
    $path=cloud_email_index_record_path($index,$email);
    if (!file_exists($path)&&!is_link($path)) return null;
    $record=cloud_json_file($path);
    if ($record===['conflict'=>true]) return $record;
    if (count($record)!==1||!is_string($record['account'] ?? null)||!cloud_id($record['account']))
        throw new RuntimeException('Invalid email identity record');
    return $record;
}
function cloud_email_atomic_json(string $path,array $value): void {
    $stage=dirname($path).'/.stage-'.bin2hex(random_bytes(16));
    cloud_write_json($stage,$value);
    if (is_link($path)||!rename($stage,$path)) {
        @unlink($stage);
        throw new RuntimeException('Identity publication failed');
    }
}
// The caller has already verified the mailbox proof and holds the root lock.
// Reserve before account publication: a crash can deny access, never assign
// the same mailbox to a different account. Operators review orphan claims.
function cloud_email_index_claim(string $root,string $email,string $account): void {
    $index=cloud_email_index($root);
    if ($index===null) return; // legacy deployment, before explicit migration
    $existing=cloud_email_index_record($index,$email);
    if ($existing!==null && ($existing['account'] ?? null)!==$account)
        cloud_reply(409,['error'=>'Email identity unavailable']);
    if ($existing===null)
        cloud_email_atomic_json(cloud_email_index_record_path($index,$email),['account'=>$account]);
}
// CLI-only maintenance audit. The caller must quiesce older writers. Use
// keyed mailbox digests in memory; emit aggregate counts, never identifiers,
// actual mailbox addresses, password hashes, HMAC keys or paths.
function cloud_email_index_audit(string $root,bool $verify): array {
    $rootLock=cloud_email_index_lock($root);
    $index=cloud_email_index($root);
    if ($verify&&$index===null) throw new RuntimeException('Identity index unavailable');
    $key=$index['key'] ?? random_bytes(32);
    $expected=[]; $verified=0; $unverified=0; $stages=0;
    foreach (new DirectoryIterator($root) as $entry) {
        if (preg_match('/\Aemail-index-stage-[0-9a-f]{32}\z/D',$entry->getFilename())) {
            $stages++; continue;
        }
        if (!preg_match('/\Aaccount-([0-9a-f]{32})\z/D',$entry->getFilename(),$match)) continue;
        if ($entry->isLink()||!$entry->isDir()||(fileperms($entry->getPathname())&0077)!==0)
            throw new RuntimeException('Invalid account during index audit');
        $accountLock=cloud_lock($entry->getPathname());
        try {
            $state=cloud_read_access($entry->getPathname());
            $identity=$state['identity'] ?? null;
            if ($identity===null) { $unverified++; continue; }
            if (!is_array($identity)||!cloud_identity_mailbox($identity['email'] ?? null)
                ||!is_int($identity['verifiedAt'] ?? null)||$identity['verifiedAt']<1
                ||!is_string($identity['passwordHash'] ?? null)||!password_get_info($identity['passwordHash'])['algo'])
                throw new RuntimeException('Invalid verified identity during audit');
            $name='email-'.hash_hmac('sha256','email:'.cloud_email_key($identity['email']),$key).'.json';
            $expected[$name]=isset($expected[$name])?['conflict'=>true]:['account'=>$match[1]];
            $verified++;
        } finally { fclose($accountLock); }
    }
    $conflicts=count(array_filter($expected,fn(array $record)=>isset($record['conflict'])));
    $missing=0; $mismatched=0; $orphans=0; $malformed=0; $changes=0;
    if ($verify) {
        foreach ($expected as $name=>$value) {
            $path=$index['dir'].'/'.$name;
            if (!file_exists($path)&&!is_link($path)) { $missing++; continue; }
            if (is_link($path)||!is_file($path)||(fileperms($path)&0077)!==0) { $malformed++; continue; }
            try { if (cloud_json_file($path)!==$value) $mismatched++; }
            catch (Throwable $error) { $malformed++; }
        }
        foreach (new DirectoryIterator($index['dir']) as $entry) {
            if (preg_match('/\Aemail-change-[0-9a-f]{32}\.json\z/D',$entry->getFilename())) $changes++;
            if (preg_match('/\Aemail-[0-9a-f]{64}\.json\z/D',$entry->getFilename())
                && !isset($expected[$entry->getFilename()])) $orphans++;
        }
    }
    fclose($rootLock);
    return ['verifiedAccounts'=>$verified,'unverifiedAccounts'=>$unverified,'distinctMailboxes'=>count($expected),
        'conflictingMailboxes'=>$conflicts,'indexPresent'=>$index!==null,'unfinishedStages'=>$stages,
        'missingRecords'=>$missing,'mismatchedRecords'=>$mismatched,'orphanRecords'=>$orphans,'malformedRecords'=>$malformed,
        'pendingEmailChanges'=>$changes,
        'consistent'=>$verify&&$missing===0&&$mismatched===0&&$orphans===0&&$malformed===0&&$stages===0&&$changes===0];
}
function cloud_email_index_migrate(string $root): array {
    $lock=cloud_email_index_lock($root);
    if (cloud_email_index($root)!==null) throw new RuntimeException('Index already exists');
    $stage=$root.'/email-index-stage-'.bin2hex(random_bytes(16));
    if (!mkdir($stage,0700)) throw new RuntimeException('Index staging failed');
    $key=random_bytes(32);
    $dummy=password_hash(bin2hex(random_bytes(32)),PASSWORD_DEFAULT);
    if (!is_string($dummy)) throw new RuntimeException('Password hashing failed');
    cloud_write_json($stage.'/key.json',['key'=>bin2hex($key),'dummyHash'=>$dummy]);
    $index=['dir'=>$stage,'key'=>$key];
    $verified=0; $conflicts=0;
    foreach (new DirectoryIterator($root) as $entry) {
        if (!preg_match('/\Aaccount-([0-9a-f]{32})\z/D',$entry->getFilename(),$match)) continue;
        if ($entry->isLink()||!$entry->isDir()||(fileperms($entry->getPathname())&0077)!==0)
            throw new RuntimeException('Invalid account during index migration');
        $accountLock=cloud_lock($entry->getPathname());
        $access=cloud_read_access($entry->getPathname());
        $identity=$access['identity'] ?? null;
        if ($identity!==null) {
            if (!is_array($identity)||!cloud_identity_mailbox($identity['email'] ?? null)
                ||!is_int($identity['verifiedAt'] ?? null)||$identity['verifiedAt']<1
                ||!is_string($identity['passwordHash'] ?? null)||!password_get_info($identity['passwordHash'])['algo'])
                throw new RuntimeException('Invalid verified identity during migration');
            $email=$identity['email'];
            $record=cloud_email_index_record($index,$email);
            $path=cloud_email_index_record_path($index,$email);
            if ($record===null) cloud_email_atomic_json($path,['account'=>$match[1]]);
            elseif (!isset($record['conflict'])) {
                cloud_email_atomic_json($path,['conflict'=>true]); $conflicts++;
            }
            $verified++;
        }
        fclose($accountLock);
    }
    $target=$root.'/email-index-v1';
    if (file_exists($target)||is_link($target)||!rename($stage,$target))
        throw new RuntimeException('Index activation failed');
    return ['verifiedAccounts'=>$verified,'conflictingMailboxes'=>$conflicts];
}
function cloud_email_index_required(string $root): array {
    $index=cloud_email_index($root);
    if ($index===null) cloud_reply(503,['error'=>'Email sign-in unavailable']);
    return $index;
}
// Fixed-size HMAC bucket namespaces avoid an unbounded file per attacker
// address. Collisions conservatively share a budget; proxy limits are still
// required for distributed abuse. Trust only the actual connection address.
function cloud_email_rate(array $index,string $email,string $purpose): void {
    $ip=$_SERVER['REMOTE_ADDR'] ?? '';
    if (!is_string($ip)||!filter_var($ip,FILTER_VALIDATE_IP)) cloud_reply(429,['error'=>'Try again later']);
    $lockPath=$index['dir'].'/rate.lock';
    if (is_link($lockPath)) throw new RuntimeException('Invalid rate lock');
    $lock=fopen($lockPath,'c');
    if (!$lock||!chmod($lockPath,0600)||!flock($lock,LOCK_EX|LOCK_NB))
        cloud_reply(429,['error'=>'Try again later']);
    $now=time();
    foreach (['ip'=>[$ip,48],'mail'=>[cloud_email_key($email),16]] as $kind=>[$value,$limit]) {
        $bucket=substr(hash_hmac('sha256',$purpose.':'.$kind.':'.$value,$index['key']),0,3);
        $path=$index['dir'].'/rate-'.$purpose.'-'.$kind.'-'.$bucket.'.json';
        $state=file_exists($path)||is_link($path)?cloud_json_file($path):['start'=>$now,'count'=>0];
        if (!is_int($state['start'] ?? null)||!is_int($state['count'] ?? null)||$state['count']<0
            ||$state['start']>$now) throw new RuntimeException('Invalid authentication budget');
        if ($state['start']<=$now-900) $state=['start'=>$now,'count'=>0];
        if ($state['count']>=$limit) cloud_reply(429,['error'=>'Try again later']);
        $state['count']++;
        cloud_email_atomic_json($path,$state);
    }
    fclose($lock);
}
// An index entry alone is not authorization. Revalidate the authoritative
// verified identity under the account lock; duplicate, missing, suspended,
// busy or stale records all fail closed.
function cloud_email_account(string $root,array $index,string $email): ?array {
    $record=cloud_email_index_record($index,$email);
    $id=$record['account'] ?? null;
    if ($id===null) return null;
    $dir=$root.'/account-'.$id;
    if (is_link($dir)||!is_dir($dir)||(fileperms($dir)&0077)!==0) return null;
    $lockPath=$dir.'/lock';
    if (is_link($lockPath)) throw new RuntimeException('Invalid account lock');
    $lock=fopen($lockPath,'c');
    if (!$lock||!flock($lock,LOCK_EX|LOCK_NB)) {
        if (is_resource($lock)) fclose($lock);
        return null;
    }
    $state=cloud_read_access($dir);
    $identity=$state['identity'] ?? null;
    if ($state===null||$state['suspended']||!is_array($identity)
        ||!cloud_identity_mailbox($identity['email'] ?? null)
        ||!is_int($identity['verifiedAt'] ?? null)||$identity['verifiedAt']<1
        ||!is_string($identity['passwordHash'] ?? null)
        ||!hash_equals(cloud_email_key($identity['email']),cloud_email_key($email))) {
        fclose($lock); return null;
    }
    return ['id'=>$id,'dir'=>$dir,'state'=>$state,'lock'=>$lock];
}
function cloud_email_binding(array $state): string {
    return hash('sha256',json_encode([$state['hash'],$state['identity']['passwordHash'],$state['mfa'] ?? null],JSON_THROW_ON_ERROR));
}
function cloud_email_token_available(string $root,array $state,string $token): void {
    $path=$root.'/token-'.$token.'.json';
    if (hash_equals($state['hash'],$token)||isset($state['recoveryHash'])&&hash_equals($state['recoveryHash'],$token)
        ||file_exists($path)||is_link($path)) cloud_reply(409,['error'=>'Use fresh independent credentials']);
}
function cloud_email_device_login(string $root): never {
    $index=cloud_email_index_required($root);
    $body=cloud_identity_body();
    $email=cloud_identity_email($body['email'] ?? null);
    $password=cloud_identity_password($body['password'] ?? null);
    $token=cloud_recovery_secret($body['token'] ?? null);
    cloud_email_rate($index,$email,'login');
    $context=cloud_email_account($root,$index,$email);
    // Always perform a password check for a well-formed email, including
    // unknown/conflicting addresses. Historical hash costs can differ.
    $valid=password_verify($password,$context['state']['identity']['passwordHash'] ?? $index['dummyHash']);
    if ($context===null||!$valid) cloud_reply(401,['error'=>'Sign-in failed']);
    $state=$context['state'];
    cloud_email_token_available($root,$state,$token);
    if (cloud_mfa_record($state)===null) {
        unset($state['emailLoginChallenge']);
        cloud_session_issue($root,$context['dir'],$context['id'],$state,$token);
    }
    $challenge=bin2hex(random_bytes(32));
    $state['emailLoginChallenge']=['hash'=>hash('sha256',$challenge),'tokenHash'=>$token,
        'binding'=>cloud_email_binding($state),'expires'=>time()+300,'attempts'=>0];
    cloud_write_access($context['dir'],$state);
    cloud_reply(200,['mfaRequired'=>true,'challenge'=>$challenge]);
}
function cloud_email_device_mfa(string $root): never {
    $index=cloud_email_index_required($root);
    $body=cloud_identity_body();
    $email=cloud_identity_email($body['email'] ?? null);
    $challenge=cloud_recovery_secret($body['challenge'] ?? null);
    $token=cloud_recovery_secret($body['token'] ?? null);
    cloud_email_rate($index,$email,'login');
    $context=cloud_email_account($root,$index,$email);
    if ($context===null) cloud_reply(401,['error'=>'Sign-in failed']);
    $state=$context['state'];
    $pending=$state['emailLoginChallenge'] ?? null;
    if (!is_array($pending)||!is_int($pending['expires'] ?? null)||$pending['expires']<time()
        ||!is_int($pending['attempts'] ?? null)||$pending['attempts']>=5||$pending['attempts']<0
        ||!is_string($pending['hash'] ?? null)||!hash_equals($pending['hash'],$challenge)
        ||!is_string($pending['tokenHash'] ?? null)||!hash_equals($pending['tokenHash'],$token)
        ||!is_string($pending['binding'] ?? null)||!hash_equals($pending['binding'],cloud_email_binding($state))
        ||cloud_mfa_record($state)===null) cloud_reply(401,['error'=>'Sign-in failed']);
    cloud_email_token_available($root,$state,$token);
    $verified=cloud_mfa_factor($context['id'],$state,$body['mfa'] ?? null,time());
    if ($verified===null) {
        $state['emailLoginChallenge']['attempts']++;
        cloud_write_access($context['dir'],$state);
        cloud_reply(401,['error'=>'Sign-in failed']);
    }
    unset($verified['emailLoginChallenge']);
    cloud_session_issue($root,$context['dir'],$context['id'],$verified,$token);
}
// An immutable journal contains only private HMAC-derived basenames, not
// email addresses or bearer material. It survives the account rename and
// lets an operator reconcile either side of an interrupted index transition.
function cloud_email_change_journal(array $index,string $account,string $old,string $new): string {
    $path=$index['dir'].'/email-change-'.$account.'.json';
    $record=['old'=>basename(cloud_email_index_record_path($index,$old)),
        'new'=>basename(cloud_email_index_record_path($index,$new))];
    if (file_exists($path)||is_link($path)) {
        if (cloud_json_file($path)!==$record) throw new RuntimeException('Pending email change requires review');
    } else cloud_email_atomic_json($path,$record);
    return $path;
}
function cloud_email_change_reconcile_one(array $index,string $account,array $state,string $path): void {
    $record=cloud_json_file($path);
    $email=$state['identity']['email'] ?? null;
    if (!cloud_identity_mailbox($email)||!is_int($state['identity']['verifiedAt'] ?? null)
        ||$state['identity']['verifiedAt']<1||count($record)!==2
        ||!is_string($record['old'] ?? null)||!is_string($record['new'] ?? null)
        ||!preg_match('/\Aemail-[0-9a-f]{64}\.json\z/D',$record['old'])
        ||!preg_match('/\Aemail-[0-9a-f]{64}\.json\z/D',$record['new'])
        ||$record['old']===$record['new']) throw new RuntimeException('Invalid email change journal');
    $active=basename(cloud_email_index_record_path($index,$email));
    if ($active!==$record['old']&&$active!==$record['new'])
        throw new RuntimeException('Email change journal does not match account');
    if (cloud_email_index_record($index,$email)!==['account'=>$account])
        throw new RuntimeException('Authoritative email claim unavailable');
    $other=$index['dir'].'/'.($active===$record['old']?$record['new']:$record['old']);
    // Never delete a conflict, other account's claim, or redirected file.
    if (file_exists($other)||is_link($other)) {
        if (cloud_json_file($other)!==['account'=>$account]||!unlink($other))
            throw new RuntimeException('Email claim cleanup requires review');
    }
    if (!unlink($path)) throw new RuntimeException('Email change journal cleanup requires review');
}
function cloud_email_changes_reconcile(string $root): array {
    $rootLock=cloud_email_index_lock($root);
    $index=cloud_email_index($root);
    if ($index===null) throw new RuntimeException('Identity index unavailable');
    $reconciled=0; $unresolved=0;
    foreach (new DirectoryIterator($index['dir']) as $entry) {
        if (!preg_match('/\Aemail-change-([0-9a-f]{32})\.json\z/D',$entry->getFilename(),$match)) continue;
        $dir=$root.'/account-'.$match[1];
        try {
            if (is_link($dir)||!is_dir($dir)||(fileperms($dir)&0077)!==0) throw new RuntimeException('Account unavailable');
            $lock=cloud_lock($dir);
            try {
                $state=cloud_read_access($dir);
                if ($state===null) throw new RuntimeException('Account unavailable');
                cloud_email_change_reconcile_one($index,$match[1],$state,$entry->getPathname());
                $reconciled++;
            } finally { fclose($lock); }
        } catch (Throwable $error) { $unresolved++; }
    }
    fclose($rootLock);
    return ['reconciled'=>$reconciled,'unresolved'=>$unresolved];
}
// Caller holds the root identity lock before the account lock. Require
// possession of both mailboxes plus fresh password/MFA and the same device.
// The old mailbox remains authoritative until the new claim is durable.
function cloud_device_email_change(string $root,array $auth,array $state,array $current,bool $finish): never {
    $index=cloud_email_index_required($root);
    $old=$state['identity']['email'] ?? null;
    if (!cloud_identity_mailbox($old)||cloud_email_index_record($index,$old)!==['account'=>$auth['account']])
        cloud_reply(409,['error'=>'Email change unavailable']);
    $body=cloud_identity_body();
    $directory=$auth['directory'];
    $now=time();
    if (!$finish) {
        $email=cloud_identity_email($body['email'] ?? null);
        if (hash_equals(cloud_email_key($old),cloud_email_key($email)))
            cloud_reply(400,['error'=>'Choose a different email address']);
        $from=cloud_identity_mail_config();
        if ($from===null) cloud_reply(503,['error'=>'Email verification unavailable']);
        $budget=$state['emailChangeBudget'] ?? ['start'=>$now,'count'=>0,'last'=>0];
        if (!is_array($budget)||!is_int($budget['start'] ?? null)||!is_int($budget['count'] ?? null)
            ||!is_int($budget['last'] ?? null)||$budget['count']<0||$budget['start']>$now||$budget['last']>$now)
            throw new RuntimeException('Invalid email change budget');
        if ($budget['last']>$now-60) cloud_reply(429,['error'=>'Try again later']);
        if ($budget['start']<=$now-3600) $budget=['start'=>$now,'count'=>0,'last'=>0];
        if ($budget['count']>=5) cloud_reply(429,['error'=>'Try again later']);
        $state=cloud_mfa_budget($directory,$state);
        if (!cloud_mfa_password($state,$body['password'] ?? null)
            ||($next=cloud_mfa_factor($auth['account'],$state,$body['mfa'] ?? null,$now))===null)
            cloud_reply(401,['error'=>'Security authorization failed']);
        // Bound repeated authenticated attempts toward arbitrary recipients.
        cloud_email_rate($index,$email,'change');
        $oldCode=bin2hex(random_bytes(32));
        $newCode=bin2hex(random_bytes(32));
        $next['emailChangePending']=['email'=>$email,'oldEmail'=>$old,'owner'=>$current['id'],
            'binding'=>cloud_email_binding($next),'oldHash'=>hash('sha256',$oldCode),
            'newHash'=>hash('sha256',$newCode),'expires'=>$now+900,'attempts'=>0];
        $next['emailChangeBudget']=['start'=>$budget['start'],'count'=>$budget['count']+1,'last'=>$now];
        unset($next['mfaBudget'],$next['kind']);
        cloud_write_access($directory,$next);
        if (!cloud_identity_deliver($root,$auth['account'],$old,$oldCode,$from,'current email change verification')
            ||!cloud_identity_deliver($root,$auth['account'],$email,$newCode,$from,'new email change verification')) {
            unset($next['emailChangePending']);
            cloud_write_access($directory,$next);
            cloud_reply(503,['error'=>'Email delivery unavailable']);
        }
        cloud_reply(200,['sent'=>true]);
    }
    $pending=$state['emailChangePending'] ?? null;
    if (!is_array($pending)||($pending['owner'] ?? null)!==$current['id']
        ||($pending['oldEmail'] ?? null)!==$old||!cloud_identity_mailbox($pending['email'] ?? null)
        ||!is_int($pending['expires'] ?? null)||$pending['expires']<$now
        ||!is_int($pending['attempts'] ?? null)||$pending['attempts']<0||$pending['attempts']>=5
        ||!is_string($pending['binding'] ?? null)||!hash_equals($pending['binding'],cloud_email_binding($state))
        ||!is_string($pending['oldHash'] ?? null)||!is_string($pending['newHash'] ?? null))
        cloud_reply(401,['error'=>'Email verification failed']);
    $oldProof=cloud_recovery_secret($body['oldCode'] ?? null);
    $newProof=cloud_recovery_secret($body['newCode'] ?? null);
    if (!hash_equals($pending['oldHash'],$oldProof)||!hash_equals($pending['newHash'],$newProof)) {
        $state['emailChangePending']['attempts']++;
        unset($state['kind']);
        cloud_write_access($directory,$state);
        cloud_reply(401,['error'=>'Email verification failed']);
    }
    $email=$pending['email'];
    // A prior interrupted claim of the same mailbox for this same account
    // can resume. Another account or quarantined duplicate cannot be merged.
    $existing=cloud_email_index_record($index,$email);
    if ($existing!==null&&$existing!==['account'=>$auth['account']])
        cloud_reply(409,['error'=>'Email identity unavailable']);
    $journal=cloud_email_change_journal($index,$auth['account'],$old,$email);
    cloud_email_index_claim($root,$email,$auth['account']);
    $state['identity']['email']=$email;
    $state['identity']['verifiedAt']=$now;
    // The existing independent primary/recovery credentials remain valid.
    // All device sessions and old email/password-reset proofs are revoked.
    unset($state['kind'],$state['sessions'],$state['emailChangePending'],$state['passwordReset'],
        $state['emailResetChallenge'],$state['emailLoginChallenge'],$state['identityPending'],
        $state['registrationReceipt'],$state['mfaPending']);
    cloud_write_access($directory,$state);
    // If interrupted here, the old index entry is stale and cannot authorize
    // access: cloud_email_account revalidates the authoritative mailbox.
    // The audit reports the orphan for supervised reconciliation.
    cloud_email_change_reconcile_one($index,$auth['account'],$state,$journal);
    cloud_reply(200,['updated'=>true]);
}
if (PHP_SAPI==='cli' && realpath($_SERVER['SCRIPT_FILENAME'] ?? '')===__FILE__) {
    require __DIR__.'/core.php';
    require __DIR__.'/accounts.php';
    require __DIR__.'/identity.php';
    try {
        $command=$argv[1] ?? '';
        if (!in_array($command,['preflight','migrate','verify','reconcile-changes'],true)) throw new RuntimeException('Unsupported operation');
        $result=match($command) {
            'migrate'=>cloud_email_index_migrate(cloud_root()),
            'reconcile-changes'=>cloud_email_changes_reconcile(cloud_root()),
            default=>cloud_email_index_audit(cloud_root(),$command==='verify'),
        };
        echo json_encode($result,JSON_THROW_ON_ERROR).PHP_EOL;
        if ($command==='verify'&&!$result['consistent']||$command==='reconcile-changes'&&$result['unresolved']!==0) exit(2);
    } catch (Throwable $error) {
        fwrite(STDERR,"Identity migration failed; preserve private state for operator review.\n");
        exit(1);
    }
}
