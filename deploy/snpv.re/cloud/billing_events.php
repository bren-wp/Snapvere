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
    $receipt=cloud_json_file($path);
    if (($receipt['eventHash'] ?? null)!==hash('sha256',$event)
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
