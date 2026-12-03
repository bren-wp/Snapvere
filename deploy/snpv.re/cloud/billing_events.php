<?php
// Snapvere by Brendigo
declare(strict_types=1);

// Receipts are private, account-scoped and written under the existing account
// lock only AFTER provider reconciliation. No event body or credentials saved.
const CLOUD_BILLING_RECEIPT_LIMIT = 10000;
function cloud_billing_receipt_path(string $directory,string $event,bool $live): string {
    if (!stripe_id($event,'evt')) throw new RuntimeException('Invalid event ID');
    return $directory.'/billing-event-'.($live?'live':'test').'-'.hash('sha256',$event).'.json';
}
function cloud_billing_receipt_exists(string $directory,string $event,bool $live,string $binding,string $type): bool {
    $path=cloud_billing_receipt_path($directory,$event,$live);
    if (!file_exists($path)&&!is_link($path)) return false;
    $receipt=cloud_json_file($path);
    if (($receipt['version'] ?? null)!==1 || ($receipt['eventHash'] ?? null)!==hash('sha256',$event)
        || ($receipt['live'] ?? null)!==$live || ($receipt['binding'] ?? null)!==$binding
        || ($receipt['type'] ?? null)!==$type || !is_int($receipt['completedAt'] ?? null)
        || $receipt['completedAt']<1) throw new RuntimeException('Invalid billing receipt');
    return true;
}
function cloud_billing_receipt_capacity(string $directory): void {
    $count=0;
    foreach (new DirectoryIterator($directory) as $entry) {
        if (preg_match('/\Abilling-event-(?:test|live)-[0-9a-f]{64}\.json\z/D',$entry->getFilename())
            && ++$count>=CLOUD_BILLING_RECEIPT_LIMIT)
            throw new RuntimeException('Billing receipt capacity reached');
    }
}
function cloud_billing_receipt_commit(string $directory,string $event,bool $live,string $binding,string $type): void {
    if (!cloud_id($binding)) throw new RuntimeException('Invalid billing binding');
    if (cloud_billing_receipt_exists($directory,$event,$live,$binding,$type)) return;
    $target=cloud_billing_receipt_path($directory,$event,$live);
    $temp=$directory.'/billing-receipt-'.bin2hex(random_bytes(16)).'.tmp';
    cloud_write_json($temp,['version'=>1,'eventHash'=>hash('sha256',$event),'live'=>$live,
        'binding'=>$binding,'type'=>$type,'completedAt'=>time()]);
    if (file_exists($target)||is_link($target)||!rename($temp,$target))
        throw new RuntimeException('Billing receipt publication failed');
}
