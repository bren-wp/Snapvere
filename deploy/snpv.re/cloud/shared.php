<?php
// Snapvere by Brendigo
declare(strict_types=1);
require __DIR__.'/core.php';
require __DIR__.'/accounts.php';
require __DIR__.'/links.php';
cloud_headers();
if (!cloud_tls()) cloud_reply(403,['error'=>'HTTPS required']);
header("Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src blob:; media-src 'self' blob:; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
$method=$_SERVER['REQUEST_METHOD'] ?? '';
if ($method==='POST') {
    $origin=$_SERVER['HTTP_ORIGIN'] ?? '';
    if ($origin!=='' && $origin!=='https://snpv.re') cloud_reply(403,['error'=>'Origin unavailable']);
    $length=filter_var($_SERVER['CONTENT_LENGTH'] ?? '',FILTER_VALIDATE_INT,['options'=>['min_range'=>1,'max_range'=>256]]);
    if ($length===false) cloud_reply(400,['error'=>'Invalid request']);
    try {
        $root=cloud_root();
        if (($_POST['mode'] ?? '')==='video_prepare') cloud_link_video_prepare($root,$_POST['key'] ?? null);
        cloud_link_open($root,$_POST['key'] ?? null,($_POST['mode'] ?? '')==='preview');
    }
    catch (Throwable $error) {cloud_reply(404,['error'=>'Link unavailable']);}
}
if ($method!=='GET') cloud_reply(405,['error'=>'Unsupported request']);
if (isset($_GET['player'])) {
    if (($_SERVER['HTTP_SEC_FETCH_SITE'] ?? '')==='cross-site') cloud_reply(404,['error'=>'Link unavailable']);
    try {cloud_link_video_stream(cloud_root(),$_GET['player']);}
    catch (Throwable $error) {cloud_reply(404,['error'=>'Link unavailable']);}
}
header('Content-Type: text/html; charset=utf-8');
?>
<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Shared media | Snapvere</title><link rel="icon" href="/favicon.svg"><link rel="stylesheet" href="cloud.css"><script src="shared.js" defer></script></head>
<body><main><a href="/">SNAPVERE</a><h1>Shared media</h1><p>Someone shared a private media link with you. No account is needed to view or download it.</p>
<section><p id="share-status" role="status" aria-live="polite">Checking link…</p>
<form id="share-download" method="post" action="shared.php" hidden><input type="hidden" name="key" id="share-key"><input type="hidden" name="mode" value="download">
<button type="submit">Download original</button><button type="button" id="share-preview">Preview</button></form>
<div id="share-media"></div></section></main></body></html>
