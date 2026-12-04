<?php
// Snapvere by Brendigo
declare(strict_types=1);
require __DIR__.'/../deploy/snpv.re/cloud/core.php';
require __DIR__.'/../deploy/snpv.re/cloud/billing.php';
require __DIR__.'/../deploy/snpv.re/cloud/billing_events.php';
function check(bool $value): void { if (!$value) throw new RuntimeException('Billing test failed'); }
$now=1700000000; $body='{"id":"evt_fixture"}'; $secret='whsec_fixture';
$signature='t='.$now.',v1='.hash_hmac('sha256',$now.'.'.$body,$secret);
check(stripe_verified_signature($body,$signature,$secret,$now));
check(!stripe_verified_signature($body.' ',$signature,$secret,$now));
check(!stripe_verified_signature($body,$signature,$secret,$now+301));
check(!stripe_verified_signature($body,'t='.$now.','.$signature,$secret,$now));
$account=str_repeat('a',32); $binding=str_repeat('b',32);
$state=['binding'=>$binding,'price'=>'price_fixture','live'=>false];
$end=$now+86400;
$sub=['livemode'=>false,'metadata'=>['snapvere_account'=>$account,'snapvere_binding'=>$binding],
    'status'=>'active','customer'=>'cus_fixture',
    'items'=>['has_more'=>false,'data'=>[['id'=>'si_fixture','price'=>['id'=>'price_fixture'],'quantity'=>1,'current_period_end'=>$end]]],
    'latest_invoice'=>['status'=>'paid','livemode'=>false,'customer'=>'cus_fixture','amount_paid'=>100,
        'lines'=>['has_more'=>false,'data'=>[['parent'=>['subscription_item_details'=>['subscription_item'=>'si_fixture']],
          'pricing'=>['price_details'=>['price'=>'price_fixture']],'period'=>['end'=>$end]]]]]];
check(stripe_paid_until($sub,$account,$state,$now)===$end);
$unpaid=$sub; $unpaid['latest_invoice']['status']='open';
check(stripe_paid_until($unpaid,$account,$state,$now)===null);
$wrong=$sub; $wrong['items']['data'][0]['price']['id']='price_other';
check(stripe_paid_until($wrong,$account,$state,$now)===null);
$wrong=$sub; $wrong['latest_invoice']['lines']['data'][0]['period']['end']=$now;
check(stripe_paid_until($wrong,$account,$state,$now)===null);
$wrong=$sub; $wrong['latest_invoice']['amount_paid']=0;
check(stripe_paid_until($wrong,$account,$state,$now)===null);
check(stripe_paid_until($sub,str_repeat('c',32),$state,$now)===null);
check(stripe_paid_until($sub,$account,$state,$end)===null);
check(stripe_paid_until(array_replace($sub,['status'=>'canceled']),$account,$state,$now)===null);
check(stripe_hosted_url('https://checkout.stripe.com/c/pay/fixture','checkout.stripe.com')==='https://checkout.stripe.com/c/pay/fixture');
try {stripe_hosted_url('https://checkout.stripe.com@evil.invalid/','checkout.stripe.com'); throw new LogicException('Unsafe URL accepted');}
catch (RuntimeException $error) {check($error->getMessage()==='Invalid payment URL');}
$sub['cancel_at_period_end']=true;
$sub['latest_invoice']+=['id'=>'in_fixture','currency'=>'eur','amount_due'=>100,'created'=>$now];
$summary=stripe_subscription_summary($sub,$account,$state,$now);
check($summary['status']==='active' && $summary['cancelAtPeriodEnd']===true);
check($summary['invoice']===['status'=>'paid','currency'=>'eur','amountPaid'=>100,'amountDue'=>100,'created'=>$now]);
$bad=$sub; $bad['latest_invoice']['customer']='cus_other';
check(stripe_invoice_summary($bad,$state)===null);
$bad=$sub; $bad['latest_invoice']['livemode']=true;
check(stripe_invoice_summary($bad,$state)===null);
$bad=$sub; $bad['latest_invoice']['currency']='<x>';
check(stripe_invoice_summary($bad,$state)===null);
$stored=$state+['started'=>$now,'quota'=>8192,'summary'=>$summary,'customer'=>'cus_fixture'];
$stored['summary']['invoice']['secret']='must not be exposed';
check(cloud_billing_summary(['billing'=>$stored])===$summary);
check(cloud_billing_summary([])===null);
echo "Stripe billing signature, account binding, verified invoice periods, summary privacy and redirect validation PASS\n";

$plans=cloud_billing_plans('{"monthly":{"price":"price_month","quota":1024,"interval":"month"},"annual":{"price":"price_year","quota":2048,"interval":"year"}}',false,false);
$config=['plans'=>$plans,'defaultPlan'=>'monthly'];
check(cloud_billing_pick_plan($config,'')['id']==='monthly');
check(cloud_billing_pick_plan($config,'annual')['quota']===2048);
check(!isset(cloud_billing_public_plans($config)[0]['price']));
check(cloud_billing_plans(false,'price_legacy',1024)['default']['interval']===null);
try { cloud_billing_pick_plan($config,'unknown'); throw new LogicException('Unknown plan accepted'); }
catch (InvalidArgumentException $error) {}
try { cloud_billing_plans('{"bad":{"price":"price_bad","quota":-1,"interval":"day"}}',false,false); throw new LogicException('Invalid plan accepted'); }
catch (RuntimeException $error) {}
$price=['id'=>'price_year','livemode'=>false,'active'=>true,'type'=>'recurring','recurring'=>['interval'=>'year','interval_count'=>1]];
check(stripe_price_matches_plan($price,$plans['annual'],false));
check(!stripe_price_matches_plan($price,$plans['annual'],true));
check(!stripe_price_matches_plan($price,$plans['monthly'],false));
$annualState=$state+['interval'=>'year'];
check(stripe_paid_until($sub,$account,$annualState,$now)===null);
$annualSub=$sub;
$annualSub['items']['data'][0]['price']['recurring']=['interval'=>'year','interval_count'=>1];
check(stripe_paid_until($annualSub,$account,$annualState,$now)===$end);
$directory=sys_get_temp_dir().'/snapvere-billing-test-'.bin2hex(random_bytes(16));
check(mkdir($directory,0700));
try {
    $event='evt_fixture_receipt';
    check(!cloud_billing_receipt_exists($directory,$event,false,$binding,'invoice.paid'));
    cloud_billing_receipt_capacity($directory);
    try { cloud_billing_receipt_commit($directory,$event,false,$binding,'invoice.paid'); throw new LogicException('Missing intent accepted'); }
    catch (RuntimeException $error) {}
    cloud_billing_receipt_begin($directory,$event,false,$binding,'invoice.paid');
    $pending=cloud_billing_receipt_read($directory,$event,false,$binding,'invoice.paid');
    check($pending['status']==='pending' && !isset($pending['completedAt']));
    check(!cloud_billing_receipt_exists($directory,$event,false,$binding,'invoice.paid'));
    // Simulate process interruption before or after provider reconciliation:
    // a redelivery retains the original intent and cannot skip reconciliation.
    cloud_billing_receipt_begin($directory,$event,false,$binding,'invoice.paid');
    check(cloud_billing_receipt_read($directory,$event,false,$binding,'invoice.paid')===$pending);
    try { cloud_billing_receipt_begin($directory,$event,false,$binding,'invoice.payment_failed'); throw new LogicException('Conflicting pending event accepted'); }
    catch (RuntimeException $error) {}
    check(!cloud_billing_receipt_exists($directory,$event,true,$binding,'invoice.paid'));
    cloud_billing_receipt_commit($directory,$event,false,$binding,'invoice.paid');
    check(cloud_billing_receipt_exists($directory,$event,false,$binding,'invoice.paid'));
    check(!cloud_billing_receipt_exists($directory,$event,true,$binding,'invoice.paid'));
    cloud_billing_receipt_commit($directory,$event,false,$binding,'invoice.paid');
    check(count(glob($directory.'/*'))===1);
    try { cloud_billing_receipt_exists($directory,$event,false,$binding,'invoice.payment_failed'); throw new LogicException('Conflicting receipt accepted'); }
    catch (RuntimeException $error) {}
    $path=cloud_billing_receipt_path($directory,$event,false);
    // Backward compatibility with a previously published completed receipt.
    file_put_contents($path,json_encode(['version'=>1,'eventHash'=>hash('sha256',$event),'live'=>false,
        'binding'=>$binding,'type'=>'invoice.paid','completedAt'=>$now],JSON_THROW_ON_ERROR));
    check(cloud_billing_receipt_exists($directory,$event,false,$binding,'invoice.paid'));
    file_put_contents($path,'{}');
    try { cloud_billing_receipt_exists($directory,$event,false,$binding,'invoice.paid'); throw new LogicException('Damaged receipt accepted'); }
    catch (RuntimeException $error) {}
} finally {
    foreach (glob($directory.'/*') as $path) unlink($path);
    rmdir($directory);
}
echo "Configurable billing plans, interval/mode verification and persistent event receipt checks PASS\n";

// Isolated worker contract: never contact Stripe in this fixture.
$directory=sys_get_temp_dir().'/snapvere-billing-recovery-'.bin2hex(random_bytes(16));
check(mkdir($directory,0700));
try {
    $active=['billing'=>$state+['started'=>$now,'quota'=>8192,'session'=>'cs_fixture','subscription'=>'sub_fixture']];
    $test=['live'=>false];
    cloud_billing_receipt_begin($directory,'evt_one',false,$binding,'invoice.paid');
    cloud_billing_receipt_begin($directory,'evt_two',false,$binding,'customer.subscription.updated');
    cloud_billing_receipt_begin($directory,'evt_other',false,str_repeat('c',32),'invoice.paid');
    cloud_billing_receipt_begin($directory,'evt_live',true,$binding,'invoice.paid');
    $calls=0;
    $fail=function() use (&$calls): array {$calls++;throw new RuntimeException('Provider unavailable');};
    try { cloud_billing_recover_account($test,$directory,$account,$active,$fail); throw new LogicException('Provider failure swallowed'); }
    catch (RuntimeException $error) { check($error->getMessage()==='Provider unavailable'); }
    check(!cloud_billing_receipt_exists($directory,'evt_one',false,$binding,'invoice.paid'));
    $verified=function(array $config,string $dir,string $id,array $access) use (&$calls,$directory,$account): array {
        $calls++;check($config['live']===false&&$dir===$directory&&$id===$account);return $access;
    };
    check(cloud_billing_recover_account($test,$directory,$account,$active,$verified)===['completed'=>2,'pending'=>1]);
    check($calls===2);
    check(cloud_billing_receipt_exists($directory,'evt_one',false,$binding,'invoice.paid'));
    check(!cloud_billing_receipt_exists($directory,'evt_live',true,$binding,'invoice.paid'));
    check(cloud_billing_recover_account($test,$directory,$account,$active,$verified)===['completed'=>0,'pending'=>1]);
    check($calls===2);
    $open=$active;unset($open['billing']['subscription']);
    cloud_billing_receipt_begin($directory,'evt_open',false,$binding,'checkout.session.completed');
    check(cloud_billing_recover_account($test,$directory,$account,$open,$verified)===['completed'=>0,'pending'=>2]);
    check($calls===3&&!cloud_billing_receipt_exists($directory,'evt_open',false,$binding,'checkout.session.completed'));
    $unknown=$open;unset($unknown['billing']['session']);
    check(cloud_billing_recover_account($test,$directory,$account,$unknown,$verified)===['completed'=>0,'pending'=>2]);
    check($calls===3);
} finally {
    foreach (glob($directory.'/*') as $path) unlink($path);
    rmdir($directory);
}
echo "Scheduled billing recovery, retry safety and binding/mode isolation PASS\n";

// Writer and reader must enforce the same byte and nesting constraints.
// A rejected oversized update must never replace a previously valid state.
$directory=sys_get_temp_dir().'/snapvere-record-bound-'.bin2hex(random_bytes(16));
check(mkdir($directory,0700));
try {
    $path=$directory.'/valid.json';
    $payload=['value'=>str_repeat('a',CLOUD_MAX_RECORD_BYTES-strlen('{"value":""}'))];
    cloud_write_json($path,$payload);
    check(filesize($path)===CLOUD_MAX_RECORD_BYTES&&cloud_json_file($path)===$payload);
    $oversized=$directory.'/oversized.json';
    try { cloud_write_json($oversized,['value'=>$payload['value'].'a']); throw new LogicException('Oversized record accepted'); }
    catch (RuntimeException $error) { check($error->getMessage()==='Cloud record capacity exceeded'); }
    check(!file_exists($oversized)&&cloud_json_file($path)===$payload);
    file_put_contents($oversized,json_encode(['value'=>$payload['value'].'a'],JSON_THROW_ON_ERROR));
    try { cloud_json_file($oversized); throw new LogicException('Oversized read accepted'); }
    catch (RuntimeException $error) {}
    $nested=[];for($i=0;$i<13;$i++) $nested=['nested'=>$nested];
    $deep=$directory.'/deep.json';
    try { cloud_write_json($deep,$nested); throw new LogicException('Excess nesting accepted'); }
    catch (JsonException $error) {}
    check(!file_exists($deep));
} finally {
    foreach (glob($directory.'/*') as $path) unlink($path);
    rmdir($directory);
}
echo "Cloud bounded record read/write consistency PASS\n";
