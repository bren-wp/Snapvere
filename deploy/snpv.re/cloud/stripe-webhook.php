<?php
// Snapvere by Brendigo
declare(strict_types=1);
require __DIR__.'/core.php';
require __DIR__.'/accounts.php';
require __DIR__.'/billing.php';
require __DIR__.'/billing_events.php';
cloud_headers();
if (!cloud_tls() || ($_SERVER['REQUEST_METHOD'] ?? '')!=='POST') cloud_reply(403,['error'=>'Unavailable']);
$config=cloud_billing_config();
if ($config===null) cloud_reply(503,['error'=>'Billing unavailable']);
$body=file_get_contents('php://input',false,null,0,1048577);
if (!is_string($body) || strlen($body)>1048576
    || !stripe_verified_signature($body,$_SERVER['HTTP_STRIPE_SIGNATURE'] ?? '',$config['webhook'],time()))
    cloud_reply(400,['error'=>'Invalid webhook']);
try {
    $event=json_decode($body,true,32,JSON_THROW_ON_ERROR);
    if (!is_array($event) || ($event['livemode'] ?? null)!==$config['live']) cloud_reply(400,['error'=>'Invalid event']);
    $eventId=$event['id'] ?? null;
    if (!stripe_id($eventId,'evt')) cloud_reply(400,['error'=>'Invalid event ID']);
    $type=$event['type'] ?? ''; $object=$event['data']['object'] ?? [];
    if (!in_array($type,['checkout.session.completed','checkout.session.async_payment_succeeded',
        'checkout.session.expired','customer.subscription.created','customer.subscription.updated',
        'customer.subscription.deleted','invoice.paid','invoice.payment_failed'],true)) cloud_reply(200,['received'=>true]);
    $metadata=$object['metadata'] ?? [];
    if (str_starts_with($type,'invoice.')) $metadata=$object['parent']['subscription_details']['metadata'] ?? [];
    $account=$metadata['snapvere_account'] ?? ''; $binding=$metadata['snapvere_binding'] ?? '';
    if (!is_string($account) || !cloud_id($account) || !is_string($binding) || !cloud_id($binding)) cloud_reply(200,['received'=>true]);
    $directory=cloud_root().'/account-'.$account;
    if (!is_dir($directory) || is_link($directory) || (fileperms($directory)&0077)!==0) cloud_reply(200,['received'=>true]);
    $lock=cloud_lock($directory);
    $access=cloud_read_access($directory);
    $state=$access===null?null:cloud_billing_state($access);
    if ($state===null || !hash_equals($state['binding'],$binding)) cloud_reply(200,['received'=>true]);
    if ($state['live']!==$config['live']) throw new RuntimeException('Billing mode mismatch');
    if (cloud_billing_receipt_exists($directory,$eventId,$config['live'],$binding,$type))
        cloud_reply(200,['received'=>true]);
    cloud_billing_receipt_begin($directory,$eventId,$config['live'],$binding,$type);
    // Event delivery order is not authority: fetch current provider state
    // under the account lock. No event payload directly grants storage.
    if (!isset($state['session']) && str_starts_with($type,'checkout.session.') && stripe_id($object['id'] ?? null,'cs')) {
        // Recover the session ID if the process died after Stripe creation.
        $session=stripe_request($config,'checkout/sessions/'.$object['id']);
        if (($session['id'] ?? '')!==$object['id'] || !stripe_binding_matches($session,$account,$state)
            || ($session['mode'] ?? '')!=='subscription') throw new RuntimeException('Checkout binding mismatch');
        $state['session']=$session['id']; $access['billing']=$state; cloud_write_access($directory,$access);
    }
    // An invoice can arrive before the Checkout binding is recoverable.
    // Retry rather than recording an event that never reached reconciliation.
    if (!isset($state['session']) && !isset($state['subscription']))
        cloud_reply(503,['error'=>'Billing reconciliation pending']);
    cloud_billing_reconcile($config,$directory,$account,$access);
    cloud_billing_receipt_commit($directory,$eventId,$config['live'],$binding,$type);
    cloud_reply(200,['received'=>true]);
} catch (Throwable $error) { cloud_reply(503,['error'=>'Billing reconciliation pending']); }
