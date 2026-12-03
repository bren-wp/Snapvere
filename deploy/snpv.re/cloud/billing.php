<?php
// Snapvere by Brendigo
declare(strict_types=1);
// Optional Stripe hosted subscriptions. No card data or provider keys reach the browser.
const STRIPE_VERSION = '2025-04-30.basil';

// An optional server-side catalog replaces the legacy single-price config.
// The client never supplies a provider price, quota or billing interval.
function cloud_billing_plans(mixed $raw,mixed $legacyPrice,mixed $legacyQuota): array {
    if ($raw===false || $raw==='') {
        if (!stripe_id($legacyPrice,'price') || !is_int($legacyQuota) || $legacyQuota<1) return [];
        return ['default'=>['price'=>$legacyPrice,'quota'=>$legacyQuota,'interval'=>null]];
    }
    if (!is_string($raw)||strlen($raw)>8192) throw new RuntimeException('Invalid plan catalog');
    $items=json_decode($raw,true,8,JSON_THROW_ON_ERROR);
    if (!is_array($items)||array_is_list($items)||count($items)<1||count($items)>20)
        throw new RuntimeException('Invalid plan catalog');
    $plans=[]; $prices=[];
    foreach ($items as $id=>$item) {
        if (!is_string($id)||!preg_match('/\A[a-z][a-z0-9_-]{0,31}\z/D',$id)||!is_array($item)
            || !stripe_id($item['price'] ?? null,'price')||!is_int($item['quota'] ?? null)
            || $item['quota']<1||$item['quota']>1099511627776
            || !in_array($item['interval'] ?? null,['month','year'],true)
            || isset($prices[$item['price']])) throw new RuntimeException('Invalid plan catalog');
        $prices[$item['price']]=true;
        $plans[$id]=['price'=>$item['price'],'quota'=>$item['quota'],'interval'=>$item['interval']];
    }
    return $plans;
}
function cloud_billing_public_plans(array $config): array {
    $result=[];
    foreach ($config['plans'] as $id=>$plan)
        $result[]=['id'=>$id,'quota'=>$plan['quota'],'interval'=>$plan['interval']];
    return $result;
}
function cloud_billing_pick_plan(array $config,string $requested): array {
    $id=$requested==='' ? $config['defaultPlan'] : $requested;
    if (!isset($config['plans'][$id])) throw new InvalidArgumentException('Unknown subscription plan');
    return ['id'=>$id]+$config['plans'][$id];
}
function stripe_price_matches_plan(array $price,array $plan,bool $live): bool {
    return ($price['id'] ?? null)===$plan['price'] && ($price['livemode'] ?? null)===$live
        && ($price['active'] ?? null)===true && ($price['type'] ?? null)==='recurring'
        && ($price['recurring']['interval'] ?? null)===$plan['interval']
        && ($price['recurring']['interval_count'] ?? null)===1;
}
function cloud_billing_config(): ?array {
    $secret = getenv('SNAPVERE_STRIPE_SECRET');
    $webhook = getenv('SNAPVERE_STRIPE_WEBHOOK_SECRET');
    $price = getenv('SNAPVERE_STRIPE_PRICE');
    $mode = getenv('SNAPVERE_STRIPE_MODE');
    $quota = filter_var(getenv('SNAPVERE_STRIPE_QUOTA'), FILTER_VALIDATE_INT, ['options'=>['min_range'=>1]]);
    if (!in_array($mode, ['test','live'], true) || !is_string($secret)
        || !preg_match('/\A(?:sk|rk)_'.$mode.'_[A-Za-z0-9_]+\z/D', $secret)
        || !is_string($webhook) || !preg_match('/\Awhsec_[A-Za-z0-9]+\z/D', $webhook)
        || !function_exists('curl_init')) return null;
    try {$plans=cloud_billing_plans(getenv('SNAPVERE_STRIPE_PLANS_JSON'),$price,$quota);}
    catch (Throwable $error) {return null;}
    if (!$plans) return null;
    $default=array_key_exists('default',$plans)?'default':array_key_first($plans);
    return ['secret'=>$secret,'webhook'=>$webhook,'price'=>$plans[$default]['price'],
        'quota'=>$plans[$default]['quota'],'live'=>$mode === 'live','plans'=>$plans,'defaultPlan'=>$default];
}
function stripe_id(mixed $id, string $prefix): bool {
    return is_string($id) && strlen($id) <= 128 && preg_match('/\A'.$prefix.'_[A-Za-z0-9_]+\z/D', $id) === 1;
}
function stripe_request(array $config, string $path, ?array $form = null, ?string $key = null): array {
    // All paths constructed from validated Stripe IDs or fixed literals.
    $curl = curl_init('https://api.stripe.com/v1/'.$path);
    if (!$curl) throw new RuntimeException('Billing unavailable');
    $headers = ['Authorization: Bearer '.$config['secret'], 'Stripe-Version: '.STRIPE_VERSION];
    if ($key !== null) $headers[] = 'Idempotency-Key: '.$key;
    $body = '';
    curl_setopt_array($curl, [
        CURLOPT_HTTPHEADER=>$headers, CURLOPT_FOLLOWLOCATION=>false,
        CURLOPT_PROTOCOLS=>CURLPROTO_HTTPS, CURLOPT_CONNECTTIMEOUT=>5, CURLOPT_TIMEOUT=>25,
        CURLOPT_SSL_VERIFYPEER=>true, CURLOPT_SSL_VERIFYHOST=>2,
        CURLOPT_WRITEFUNCTION=>function($handle, string $chunk) use (&$body): int {
            if (strlen($body)+strlen($chunk)>1048576) return 0;
            $body .= $chunk; return strlen($chunk);
        },
    ]);
    if ($form !== null) {
        curl_setopt($curl, CURLOPT_POST, true);
        curl_setopt($curl, CURLOPT_POSTFIELDS, http_build_query($form, '', '&', PHP_QUERY_RFC3986));
    }
    try {
        $ok = curl_exec($curl);
        $status = curl_getinfo($curl, CURLINFO_RESPONSE_CODE);
    } finally { curl_close($curl); }
    if ($ok === false || $status < 200 || $status >= 300) throw new RuntimeException('Billing provider unavailable');
    $data = json_decode($body, true, 32, JSON_THROW_ON_ERROR);
    if (!is_array($data)) throw new RuntimeException('Invalid provider response');
    return $data;
}
function stripe_verified_signature(string $body, string $header, string $secret, int $now): bool {
    if (strlen($header)>4096) return false;
    $timestamp = null; $signatures = [];
    foreach (explode(',', $header) as $part) {
        $pieces = explode('=', trim($part), 2);
        if (count($pieces)!==2) continue;
        [$key,$value] = $pieces;
        if ($key==='t') {
            if ($timestamp!==null || !preg_match('/\A[0-9]{1,12}\z/D', $value)) return false;
            $timestamp = (int)$value;
        } elseif ($key==='v1' && preg_match('/\A[0-9a-f]{64}\z/D', $value)) $signatures[] = $value;
    }
    if ($timestamp===null || abs($now-$timestamp)>300) return false;
    $digest = hash_hmac('sha256', $timestamp.'.'.$body, $secret);
    foreach ($signatures as $signature) if (hash_equals($digest, $signature)) return true;
    return false;
}
function cloud_billing_state(array $access): ?array {
    if (!array_key_exists('billing', $access)) return null;
    $state = $access['billing'];
    if (!is_array($state) || !is_string($state['binding'] ?? null) || !cloud_id($state['binding'])
        || !is_string($state['price'] ?? null) || !stripe_id($state['price'], 'price')
        || !is_int($state['started'] ?? null) || !is_bool($state['live'] ?? null)
        || !is_int($state['quota'] ?? null) || $state['quota'] < 1
        || (isset($state['plan']) && (!is_string($state['plan']) || !preg_match('/\A[a-z][a-z0-9_-]{0,31}\z/D',$state['plan'])))
        || (isset($state['interval']) && !in_array($state['interval'],['month','year'],true))
        || (isset($state['session']) && !stripe_id($state['session'], 'cs'))
        || (isset($state['subscription']) && !stripe_id($state['subscription'], 'sub'))
        || (isset($state['customer']) && !stripe_id($state['customer'], 'cus'))) throw new RuntimeException('Invalid billing state');
    return $state;
}
function stripe_binding_matches(array $object, string $account, array $state): bool {
    return ($object['livemode'] ?? null) === $state['live']
        && ($object['metadata']['snapvere_account'] ?? '') === $account
        && ($object['metadata']['snapvere_binding'] ?? '') === $state['binding'];
}
function stripe_paid_until(array $subscription, string $account, array $state, int $now): ?int {
    if (!stripe_binding_matches($subscription, $account, $state) || ($subscription['status'] ?? '')!=='active') return null;
    $items = $subscription['items']['data'] ?? null;
    if (!is_array($items) || count($items)!==1 || ($subscription['items']['has_more'] ?? true)!==false) return null;
    $item = $items[0];
    $end = $item['current_period_end'] ?? null;
    if (isset($state['interval']) && (($item['price']['recurring']['interval'] ?? null)!==$state['interval']
        || ($item['price']['recurring']['interval_count'] ?? null)!==1)) return null;
    if (($item['price']['id'] ?? '')!==$state['price'] || ($item['quantity'] ?? null)!==1
        || !stripe_id($item['id'] ?? null, 'si') || !is_int($end) || $end<=$now) return null;
    $invoice = $subscription['latest_invoice'] ?? null;
    if (!is_array($invoice) || ($invoice['status'] ?? '')!=='paid' || ($invoice['livemode'] ?? null)!==$state['live']
        || ($invoice['customer'] ?? '')!==($subscription['customer'] ?? null)
        || !is_int($invoice['amount_paid'] ?? null) || $invoice['amount_paid']<=0
        || ($invoice['lines']['has_more'] ?? true)!==false) return null;
    foreach ($invoice['lines']['data'] ?? [] as $line) {
        if (($line['parent']['subscription_item_details']['subscription_item'] ?? '')===$item['id']
            && ($line['pricing']['price_details']['price'] ?? '')===$state['price']
            && ($line['period']['end'] ?? null)===$end) return $end;
    }
    return null;
}
// Read-only provider snapshot. It never grants entitlement and contains no
// customer contact, payment method, hosted invoice URL or provider secret.
function stripe_invoice_summary(array $subscription,array $state): ?array {
    $invoice=$subscription['latest_invoice'] ?? null;
    if (!is_array($invoice) || !stripe_id($invoice['id'] ?? null,'in')
        || ($invoice['customer'] ?? null)!==($subscription['customer'] ?? '')
        || ($invoice['livemode'] ?? null)!==$state['live']
        || !in_array($invoice['status'] ?? null,['draft','open','paid','uncollectible','void'],true)
        || !is_string($invoice['currency'] ?? null) || !preg_match('/\A[a-z]{3}\z/D',$invoice['currency'])
        || !is_int($invoice['amount_paid'] ?? null) || $invoice['amount_paid']<0
        || !is_int($invoice['amount_due'] ?? null) || $invoice['amount_due']<0
        || !is_int($invoice['created'] ?? null) || $invoice['created']<1) return null;
    return ['status'=>$invoice['status'],'currency'=>$invoice['currency'],
        'amountPaid'=>$invoice['amount_paid'],'amountDue'=>$invoice['amount_due'],'created'=>$invoice['created']];
}
function stripe_subscription_summary(array $subscription,string $account,array $state,int $now): array {
    if (!stripe_binding_matches($subscription,$account,$state)
        || !stripe_id($subscription['customer'] ?? null,'cus')
        || !in_array($subscription['status'] ?? null,['incomplete','incomplete_expired','trialing','active','past_due','canceled','unpaid','paused'],true)
        || !is_bool($subscription['cancel_at_period_end'] ?? null))
        throw new RuntimeException('Invalid subscription summary');
    return ['checkedAt'=>$now,'status'=>$subscription['status'],
        'cancelAtPeriodEnd'=>$subscription['cancel_at_period_end'],'invoice'=>stripe_invoice_summary($subscription,$state)];
}
function cloud_billing_summary(array $access): ?array {
    $state=cloud_billing_state($access);
    $value=$state['summary'] ?? null;
    if ($value===null) return null;
    if (!is_array($value) || !is_int($value['checkedAt'] ?? null) || $value['checkedAt']<1
        || !in_array($value['status'] ?? null,['incomplete','incomplete_expired','trialing','active','past_due','canceled','unpaid','paused'],true)
        || !is_bool($value['cancelAtPeriodEnd'] ?? null)) throw new RuntimeException('Invalid stored subscription summary');
    $invoice=$value['invoice'] ?? null;
    if ($invoice!==null) {
        if (!is_array($invoice) || !in_array($invoice['status'] ?? null,['draft','open','paid','uncollectible','void'],true)
            || !is_string($invoice['currency'] ?? null) || !preg_match('/\A[a-z]{3}\z/D',$invoice['currency'])
            || !is_int($invoice['amountPaid'] ?? null) || $invoice['amountPaid']<0
            || !is_int($invoice['amountDue'] ?? null) || $invoice['amountDue']<0
            || !is_int($invoice['created'] ?? null) || $invoice['created']<1) throw new RuntimeException('Invalid stored invoice summary');
        $invoice=['status'=>$invoice['status'],'currency'=>$invoice['currency'],'amountPaid'=>$invoice['amountPaid'],
            'amountDue'=>$invoice['amountDue'],'created'=>$invoice['created']];
    }
    return ['checkedAt'=>$value['checkedAt'],'status'=>$value['status'],
        'cancelAtPeriodEnd'=>$value['cancelAtPeriodEnd'],'invoice'=>$invoice];
}
function stripe_hosted_url(mixed $url, string $host): string {
    if (!is_string($url) || strlen($url)>4096) throw new RuntimeException('Invalid payment URL');
    $parts = parse_url($url);
    if (!is_array($parts) || ($parts['scheme'] ?? '')!=='https' || ($parts['host'] ?? '')!==$host
        || isset($parts['user']) || isset($parts['pass']) || isset($parts['port'])) throw new RuntimeException('Invalid payment URL');
    return $url;
}
function cloud_billing_reconcile(array $config, string $directory, string $account, array $access): array {
    $state = cloud_billing_state($access);
    if ($state === null) return $access;
    // Price and quota are snapshotted for the purchase; mode must still match.
    if ($state['live'] !== $config['live']) throw new RuntimeException('Billing mode mismatch');
    $subscription = $state['subscription'] ?? null;
    if ($subscription === null && isset($state['session'])) {
        $session = stripe_request($config, 'checkout/sessions/'.$state['session']);
        if (($session['id'] ?? '')!==$state['session'] || !stripe_binding_matches($session, $account, $state)
            || ($session['mode'] ?? '')!=='subscription') throw new RuntimeException('Checkout binding mismatch');
        if (($session['status'] ?? '')==='expired') {
            unset($access['billing']); cloud_write_access($directory, $access); return $access;
        }
        if (($session['status'] ?? '')!=='complete' || !stripe_id($session['subscription'] ?? null,'sub')) return $access;
        $subscription = $session['subscription'];
    }
    if ($subscription === null) return $access;
    $sub = stripe_request($config, 'subscriptions/'.$subscription.'?expand%5B%5D=latest_invoice');
    if (($sub['id'] ?? '')!==$subscription || !stripe_binding_matches($sub,$account,$state)
        || !stripe_id($sub['customer'] ?? null,'cus')
        || (isset($state['customer']) && $state['customer']!==$sub['customer'])) throw new RuntimeException('Subscription binding mismatch');
    $state['subscription']=$subscription; $state['customer']=$sub['customer'];
    $checked=time();
    $state['summary']=stripe_subscription_summary($sub,$account,$state,$checked);
    $paid = stripe_paid_until($sub,$account,$state,$checked);
    if ($paid!==null) {
        $access['quota']=$state['quota']; $access['expires']=$paid; $state['paid']=true;
    } elseif (($state['paid'] ?? false)===true) {
        // Do not extend an unpaid term. Retain the previous paid expiry
        // during collection retries; explicit cancellation stops new writes.
        if (in_array($sub['status'] ?? '', ['canceled','unpaid','incomplete_expired','paused'], true)) $access['expires']=1;
    }
    $access['billing']=$state;
    cloud_write_access($directory,$access);
    return $access;
}
function cloud_billing_checkout(array $config, array $auth,string $requested=''): never {
    $directory=$auth['directory']; $account=$auth['account'];
    $access=cloud_read_access($directory);
    if ($access===null) cloud_reply(409,['error'=>'Change access token before subscribing']);
    $access=cloud_billing_reconcile($config,$directory,$account,$access);
    $state=cloud_billing_state($access);
    if ($state!==null && isset($state['subscription'])) cloud_reply(409,['error'=>'Manage existing subscription']);
    if ($state!==null && $requested!=='' && $requested!==($state['plan'] ?? 'default'))
        cloud_reply(409,['error'=>'Resume existing checkout before changing plans']);
    if ($state!==null && isset($state['session'])) {
        $session=stripe_request($config,'checkout/sessions/'.$state['session']);
        if (($session['id'] ?? '')!==$state['session'] || !stripe_binding_matches($session,$account,$state)
            || ($session['status'] ?? '')!=='open') cloud_reply(409,['error'=>'Checkout awaiting reconciliation']);
        cloud_reply(200,['url'=>stripe_hosted_url($session['url'] ?? null,'checkout.stripe.com')]);
    }
    if ($state===null) {
        try {$plan=cloud_billing_pick_plan($config,$requested);}
        catch (InvalidArgumentException $error) {cloud_reply(400,['error'=>'Unknown subscription plan']);}
        if ($plan['interval']!==null) {
            $price=stripe_request($config,'prices/'.$plan['price']);
            if (!stripe_price_matches_plan($price,$plan,$config['live']))
                throw new RuntimeException('Configured recurring price mismatch');
        }
        $state=['binding'=>bin2hex(random_bytes(16)),'price'=>$plan['price'],'started'=>time(),
            'live'=>$config['live'],'quota'=>$plan['quota'],'plan'=>$plan['id']];
        if ($plan['interval']!==null) $state['interval']=$plan['interval'];
        $access['billing']=$state; cloud_write_access($directory,$access);
    }
    // Never automatically retry an ambiguous create beyond Stripe's
    // idempotency retention window. Operator reconciliation is then required.
    if (time()-$state['started']>82800 || $state['live']!==$config['live']) cloud_reply(409,['error'=>'Checkout requires operator review']);
    $metadata=['snapvere_account'=>$account,'snapvere_binding'=>$state['binding']];
    $session=stripe_request($config,'checkout/sessions',[
        'mode'=>'subscription','line_items'=>[['price'=>$state['price'],'quantity'=>1]],
        'client_reference_id'=>$account,'metadata'=>$metadata,'subscription_data'=>['metadata'=>$metadata],
        'success_url'=>'https://snpv.re/cloud/','cancel_url'=>'https://snpv.re/cloud/',
    ],'snapvere-'.$state['binding']);
    if (!stripe_id($session['id'] ?? null,'cs') || !stripe_binding_matches($session,$account,$state)
        || ($session['status'] ?? '')!=='open' || ($session['mode'] ?? '')!=='subscription') throw new RuntimeException('Invalid Checkout session');
    $state['session']=$session['id']; $access['billing']=$state; cloud_write_access($directory,$access);
    cloud_reply(200,['url'=>stripe_hosted_url($session['url'] ?? null,'checkout.stripe.com')]);
}
function cloud_billing_portal(array $config, array $auth): never {
    $access=cloud_read_access($auth['directory']);
    if ($access===null) cloud_reply(409,['error'=>'No subscription']);
    $access=cloud_billing_reconcile($config,$auth['directory'],$auth['account'],$access);
    $state=cloud_billing_state($access);
    if ($state===null || !isset($state['customer'])) cloud_reply(409,['error'=>'No subscription']);
    $portal=stripe_request($config,'billing_portal/sessions',['customer'=>$state['customer'],'return_url'=>'https://snpv.re/cloud/']);
    cloud_reply(200,['url'=>stripe_hosted_url($portal['url'] ?? null,'billing.stripe.com')]);
}
