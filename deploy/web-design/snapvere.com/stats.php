<?php
declare(strict_types=1);require __DIR__.'/core/gate-core.php';header('Content-Type: application/json; charset=utf-8');header('Cache-Control: no-store');header('X-Robots-Tag: noindex, nofollow');header('X-Content-Type-Options: nosniff');
if(!in_array($_SERVER['REQUEST_METHOD']??'',['GET','HEAD'],true)){header('Allow: GET, HEAD');http_response_code(405);exit;}
try{$dir=sv_private();$s=sv_read_state($dir.'/state.json');echo json_encode(['downloads_started'=>$s['downloads'],'verified_downloaders_90d'=>count(array_filter($s['downloaders'],fn($t)=>$t>=time()-90*86400))],JSON_THROW_ON_ERROR);}catch(Throwable $e){http_response_code(503);echo '{"error":"unavailable"}';}
