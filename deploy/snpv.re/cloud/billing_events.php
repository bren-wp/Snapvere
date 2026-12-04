<?php
// Snapvere by Brendigo
declare(strict_types=1);

// Account lock is required for every operation. Signed, account-bound event
// intent is published before provider reconciliation; only a verified
// reconciliation can transition it to completed. No event body is retained.
const CLOUD_BILLING_RECEIPT_LIMIT = 10000;
function cloud_billing_receipt_path(string $directory,string $event,bool $live): string {
    if (!stripe_id($event,'evt')) throw new RuntimeException('Invalid event ID');
    return $directory.'/billing-event-'.($live?'live':'test').'-'.hash('sha256',$event).'.json';
}
function cloud_billing_receipt_read(string $directory,string $event,bool $live,string $binding,string $type): ?array {
    if (!cloud_id($binding)) throw new RuntimeException('Invalid billing binding');
    $path=cloud_billing_receipt_path($directory,$event,$live);
    if (!file_exists($path)&&!is_link($path)) return null;
    return cloud_billing_receipt_validate(cloud_json_file($path),hash('sha256',$event),$live,$binding,$type);
}
function cloud_billing_receipt_validate(array $receipt,string $hash,bool $live,string $binding,string $type): array {
    if (!cloud_id($binding) || !preg_match('/\A[0-9a-f]{64}\z/D',$hash)
        || ($receipt['eventHash'] ?? null)!==$hash
        || ($receipt['live'] ?? null)!==$live || ($receipt['binding'] ?? null)!==$binding
        || ($receipt['type'] ?? null)!==$type) throw new RuntimeException('Invalid billing receipt');
    // Existing completed version-1 receipts remain authoritative.
    if (($receipt['version'] ?? null)===1 && is_int($receipt['completedAt'] ?? null)
        && $receipt['completedAt']>0) return $receipt;
    if (($receipt['version'] ?? null)===2 && is_int($receipt['receivedAt'] ?? null)
        && $receipt['receivedAt']>0
        && (($receipt['status'] ?? null)==='pending' && !array_key_exists('completedAt',$receipt)
            || ($receipt['status'] ?? null)==='completed' && is_int($receipt['completedAt'] ?? null)
                && $receipt['completedAt']>=$receipt['receivedAt'])) return $receipt;
    throw new RuntimeException('Invalid billing receipt');
}
function cloud_billing_receipt_exists(string $directory,string $event,bool $live,string $binding,string $type): bool {
    $record=cloud_billing_receipt_read($directory,$event,$live,$binding,$type);
    return $record!==null && (($record['version'] ?? null)===1 || $record['status']==='completed');
}
function cloud_billing_receipt_capacity(string $directory): void {
    $count=0;
    foreach (new DirectoryIterator($directory) as $entry) {
        if (preg_match('/\Abilling-event-(?:test|live)-[0-9a-f]{64}\.json\z/D',$entry->getFilename())
            && ++$count>=CLOUD_BILLING_RECEIPT_LIMIT)
            throw new RuntimeException('Billing receipt capacity reached');
    }
}
function cloud_billing_receipt_publish(string $target,array $record,bool $replace): void {
    if (is_link($target)||file_exists($target)!==$replace)
        throw new RuntimeException('Billing receipt publication conflict');
    $temp=dirname($target).'/billing-receipt-'.bin2hex(random_bytes(16)).'.tmp';
    cloud_write_json($temp,$record);
    if (is_link($target)||!rename($temp,$target))
        throw new RuntimeException('Billing receipt publication failed');
}
function cloud_billing_receipt_begin(string $directory,string $event,bool $live,string $binding,string $type): void {
    if (cloud_billing_receipt_read($directory,$event,$live,$binding,$type)!==null) return;
    cloud_billing_receipt_capacity($directory);
    cloud_billing_receipt_publish(cloud_billing_receipt_path($directory,$event,$live),
        ['version'=>2,'eventHash'=>hash('sha256',$event),'live'=>$live,'binding'=>$binding,
        'type'=>$type,'receivedAt'=>time(),'status'=>'pending'],false);
}
function cloud_billing_receipt_commit(string $directory,string $event,bool $live,string $binding,string $type): void {
    $record=cloud_billing_receipt_read($directory,$event,$live,$binding,$type);
    if ($record===null) throw new RuntimeException('Billing reconciliation intent missing');
    if ($record['version']===1 || $record['status']==='completed') return;
    $record['status']='completed';
    $record['completedAt']=max(time(),$record['receivedAt']);
    cloud_billing_receipt_publish(cloud_billing_receipt_path($directory,$event,$live),$record,true);
}

// The private receipt retains a hash, not the Stripe event ID. A scheduled
// worker can reconcile the current subscription without replaying payloads
// or creating any new payment session. Caller holds the account lock.
function cloud_billing_recover_account(array $config,string $directory,string $account,array $access,callable $reconcile): array {
    $state=cloud_billing_state($access);
    $mode=$config['live'];
    $result=['completed'=>0,'pending'=>0];
    $records=[];
    foreach (new DirectoryIterator($directory) as $entry) {
        if (!preg_match('/\Abilling-event-(test|live)-([0-9a-f]{64})\.json\z/D',$entry->getFilename(),$match)
            || ($match[1]==='live')!==$mode) continue;
        $path=$directory.'/'.$entry->getFilename();
        $record=cloud_json_file($path);
        $binding=$record['binding'] ?? null;
        $type=$record['type'] ?? null;
        if (!is_string($binding)||!is_string($type)||!in_array($type,[
            'checkout.session.completed','checkout.session.async_payment_succeeded','checkout.session.expired',
            'customer.subscription.created','customer.subscription.updated','customer.subscription.deleted',
            'invoice.paid','invoice.payment_failed'],true)) throw new RuntimeException('Invalid billing event record');
        $record=cloud_billing_receipt_validate($record,$match[2],$mode,$binding,$type);
        if ($record['version']!==2||$record['status']!=='pending') continue;
        if (++$result['pending']>CLOUD_BILLING_RECEIPT_LIMIT) throw new RuntimeException('Billing receipt capacity exceeded');
        // Unknown/obsolete bindings need operator review. Never infer that
        // a new subscription resolves events from an earlier checkout.
        if ($state!==null && $state['live']===$mode && hash_equals($state['binding'],$binding))
            $records[$path]=$record;
    }
    if (!$records || $state===null || (!isset($state['session'])&&!isset($state['subscription']))) return $result;
    // At most one authoritative provider reconciliation per account/run.
    // Exceptions leave every receipt pending. An open/incomplete checkout
    // remains pending until provider state can be resolved.
    $next=cloud_billing_state($reconcile($config,$directory,$account,$access));
    if ($next!==null) {
        if ($next['live']!==$mode||!hash_equals($next['binding'],$state['binding']))
            throw new RuntimeException('Reconciliation binding changed');
        if (!isset($next['subscription'])) return $result;
    } elseif (!isset($state['session'])||isset($state['subscription'])) {
        throw new RuntimeException('Unexpected billing state removal');
    }
    foreach ($records as $path=>$record) {
        $record['status']='completed';
        $record['completedAt']=max(time(),$record['receivedAt']);
        cloud_billing_receipt_publish($path,$record,true);
        $result['completed']++;
        $result['pending']--;
    }
    return $result;
}

// CLI only, intended for the hosting account's scheduler. The private root
// is never exposed over HTTP. Busy accounts are retried on the next run.
if (PHP_SAPI==='cli' && realpath($_SERVER['SCRIPT_FILENAME'] ?? '')===__FILE__) {
    require __DIR__.'/core.php';
    require __DIR__.'/accounts.php';
    require __DIR__.'/billing.php';
    try {
        if (($argv[1] ?? '')!=='reconcile-pending' || count($argv)!==2)
            throw new RuntimeException('Unsupported billing maintenance command');
        $config=cloud_billing_config();
        if ($config===null) throw new RuntimeException('Billing unavailable');
        $root=cloud_root();
        $report=['accounts'=>0,'completed'=>0,'pending'=>0,'unresolvedAccounts'=>0];
        foreach (new DirectoryIterator($root) as $entry) {
            if (!preg_match('/\Aaccount-([0-9a-f]{32})\z/D',$entry->getFilename(),$match)) continue;
            $dir=$root.'/'.$entry->getFilename();
            $lock=null;
            try {
                if ($entry->isLink()||!$entry->isDir()||(fileperms($dir)&0077)!==0)
                    throw new RuntimeException('Invalid account directory');
                $lock=cloud_lock($dir);
                $access=cloud_read_access($dir);
                if ($access===null) continue;
                $report['accounts']++;
                $result=cloud_billing_recover_account($config,$dir,$match[1],$access,'cloud_billing_reconcile');
                $report['completed']+=$result['completed'];
                $report['pending']+=$result['pending'];
            } catch (Throwable $error) {
                $report['unresolvedAccounts']++;
            } finally { if (is_resource($lock)) fclose($lock); }
        }
        echo json_encode($report,JSON_THROW_ON_ERROR)."\n";
        exit($report['pending']>0||$report['unresolvedAccounts']>0?2:0);
    } catch (Throwable $error) {
        fwrite(STDERR,"Billing maintenance unavailable\n");
        exit(1);
    }
}
