<?php
// Snapvere by Brendigo
declare(strict_types=1);
// APCu only: never fall back to files, database, session storage or logging.
// Atomic bounded counters; no database, file, raw IP or proxy-header trust.
// APCu must be shared by the serving workers. Bucket collisions are conservative.
function direct_signal_counter(string $key,int $limit,int $ttl): bool {
    if (apcu_add($key,1,$ttl)) return true;
    // Supply TTL even if the entry expired between add and increment.
    $value=apcu_inc($key,1,$ok,$ttl);
    return $ok&&is_int($value)&&$value<=$limit;
}
function direct_signal_admit(bool $create=false): void {
    $address=$_SERVER['REMOTE_ADDR']??'';
    if (!is_string($address)||!filter_var($address,FILTER_VALIDATE_IP)) fail_share(400);
    $duration=$create?600:60;
    $now=time();$window=intdiv($now,$duration);
    $ttl=$duration-($now%$duration);
    // Fixed slots per window. Hash value is used only as a bucket index.
    $prefix='snapvere-direct-rate-v1:'.hash('sha256',__DIR__).':'.$duration.':'.$window.':';
    $bucket=hexdec(substr(hash('sha256',$address),0,2));
    if (!direct_signal_counter($prefix.'global',$create?128:3000,$ttl)||
        !direct_signal_counter($prefix.$bucket,$create?8:120,$ttl)) {
        header('Retry-After: '.$ttl);fail_share(429);
    }
}
function direct_signal(string $method): never {
    if ($method==='OPTIONS'&&share_origin()&&($_SERVER['HTTP_ACCESS_CONTROL_REQUEST_METHOD']??'')==='POST') {
        header('Access-Control-Allow-Methods: POST');header('Access-Control-Allow-Headers: content-type');http_response_code(204);exit;
    }
    if ($method!=='POST'||!(($_SERVER['HTTP_ORIGIN']??'')==='https://snpv.re'||share_origin())||
        ($_SERVER['CONTENT_TYPE']??'')!=='application/json'||
        parse_url($_SERVER['REQUEST_URI']??'',PHP_URL_QUERY)!==null||
        isset($_SERVER['HTTP_TRANSFER_ENCODING'])) fail_share(400);
    $len=$_SERVER['CONTENT_LENGTH']??'';
    if (!preg_match('/\A[0-9]{1,6}\z/',(string)$len)||(int)$len<1||(int)$len>101000) fail_share(400);
    $raw=file_get_contents('php://input',false,null,0,101001);
    if (!is_string($raw)||strlen($raw)!==(int)$len) fail_share(400);
    $d=json_decode($raw,true,4);
    if (!is_array($d)||!is_string($d['room']??null)||!preg_match('/\A[0-9a-f]{64}\z/',$d['room'])) fail_share(400);
    $action=$d['action']??null;$room=$d['room'];$box=$d['box']??null;
    $write=in_array($action,['create','answer'],true);
    if (!in_array($action,['create','offer','answer','poll'],true)||count($d)!==($write?3:2)||
        ($write&&(!is_string($box)||strlen($box)<40||strlen($box)>100000||!preg_match('/\A[A-Za-z0-9_-]+\z/',$box)))) fail_share(400);
    if (!function_exists('apcu_enabled')||!apcu_enabled()) fail_share(503);
    direct_signal_admit();
    if ($action==='create') direct_signal_admit(true);
    // Fixed 128 slots, independent namespace per document root.
    $slot='snapvere-direct-v1:'.hash('sha256',__DIR__).':'.(hexdec(substr($room,0,2))%128);
    $now=time();$existing=apcu_fetch($slot,$found);
    if ($action==='create') {
        if ($found) fail_share(409);
        if (!apcu_add($slot,['room'=>$room,'box'=>$box,'expires'=>$now+600],600)) fail_share(503);
        share_json(201,[]);
    }
    if (!$found||!is_array($existing)||($existing['room']??null)!==$room||($existing['expires']??0)<=$now) fail_share(404);
    if ($action==='offer') share_json(200,['box'=>$existing['box']]);
    $answerSlot=$slot.':answer';
    if ($action==='poll') {
        $answer=apcu_fetch($answerSlot,$hasAnswer);
        share_json(200,['box'=>$hasAnswer&&is_array($answer)&&($answer['room']??null)===$room?($answer['box']??null):null]);
    }
    if (!apcu_add($answerSlot,['room'=>$room,'box'=>$box],max(1,$existing['expires']-$now))) fail_share(409);
    share_json(201,[]);
}
