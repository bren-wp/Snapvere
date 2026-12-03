<?php
// Snapvere by Brendigo
declare(strict_types=1);

// Account-scoped capabilities, not hardware identifiers. Session authority
// and revocation are published atomically in the existing access record.
const CLOUD_SESSION_TTL=2592000;
const CLOUD_SESSION_LIMIT=10;
function cloud_sessions(array $state): array {
    $items=$state['sessions'] ?? [];
    if (!is_array($items) || !array_is_list($items) || count($items)>CLOUD_SESSION_LIMIT)
        throw new RuntimeException('Invalid session state');
    $seen=[];
    foreach ($items as $item) {
        if (!is_array($item) || !is_string($item['id'] ?? null) || !cloud_id($item['id'])
            || !is_string($item['hash'] ?? null) || !preg_match('/\A[0-9a-f]{64}\z/D',$item['hash'])
            || !is_int($item['created'] ?? null) || !is_int($item['expires'] ?? null)
            || $item['created']<1 || $item['expires']!==$item['created']+CLOUD_SESSION_TTL
            || isset($seen[$item['id']]) || isset($seen[$item['hash']])) throw new RuntimeException('Invalid session record');
        $seen[$item['id']]=true;$seen[$item['hash']]=true;
    }
    return $items;
}
function cloud_session_current(array $state,array $auth): ?array {
    if (($auth['record']['kind'] ?? '')!=='session') return null;
    foreach (cloud_sessions($state) as $item) {
        if ($item['expires']>=time() && hash_equals($item['hash'],$auth['hash'])
            && ($auth['record']['session'] ?? '')===$item['id']) return $item;
    }
    return null;
}
function cloud_session_issue(string $root,string $dir,string $account,array $state,string $hash): never {
    $now=time();
    $items=array_values(array_filter(cloud_sessions($state),fn(array $item)=>$item['expires']>=$now));
    if (count($items)>=CLOUD_SESSION_LIMIT) cloud_reply(409,['error'=>'Device session limit reached']);
    $id=bin2hex(random_bytes(16));
    cloud_write_json($root.'/token-'.$hash.'.json',['account'=>$account,'quota'=>$state['quota'],'kind'=>'session','session'=>$id]);
    $items[]=['id'=>$id,'hash'=>$hash,'created'=>$now,'expires'=>$now+CLOUD_SESSION_TTL];
    $state['sessions']=$items;
    unset($state['identityLoginBudget']);
    cloud_write_access($dir,$state);
    cloud_reply(200,['updated'=>true]);
}
function cloud_session_list(array $state,?array $current): never {
    $items=[];
    foreach (cloud_sessions($state) as $item) {
        if ($item['expires']<time()) continue;
        $items[]=['id'=>$item['id'],'created'=>$item['created'],'expires'=>$item['expires'],
            'current'=>$current!==null && $item['id']===$current['id']];
    }
    cloud_reply(200,['sessions'=>$items]);
}
function cloud_session_revoke(array $auth,array $state,string $id,?array $current): never {
    if (!cloud_id($id)) cloud_reply(400,['error'=>'Invalid session']);
    if ($current!==null && $current['id']!==$id) cloud_reply(403,['error'=>'Primary account access required']);
    $state['sessions']=array_values(array_filter(cloud_sessions($state),fn(array $item)=>$item['id']!==$id));
    unset($state['kind']);
    cloud_write_access($auth['directory'],$state);
    cloud_reply(200,['updated'=>true]);
}
