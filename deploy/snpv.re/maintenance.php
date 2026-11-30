<?php
// Snapvere by Brendigo
declare(strict_types=1);
if (PHP_SAPI!=='cli') {http_response_code(404);exit;}
ini_set('display_errors','0');
umask(0077);
require __DIR__.'/service.php';
require __DIR__.'/resume.php';
try {
    if ($argc!==1) throw new RuntimeException();
    $root=share_storage();$key=share_key($root);
    $lock=fopen($root.'/lock','c');
    if (!$lock||!flock($lock,LOCK_EX|LOCK_NB)) throw new RuntimeException();
    try {
        $now=milliseconds();
        $removed=maintain_expired($root,$now);
        $transfers=resume_cleanup($root,$key,$now);
        echo json_encode(['expiredRecordsRemoved'=>$removed,'expiredTransfersRemoved'=>$transfers],JSON_THROW_ON_ERROR).PHP_EOL;
    } finally {flock($lock,LOCK_UN);fclose($lock);}
} catch (Throwable $e) {fwrite(STDERR,"Maintenance unavailable; no storage initialization attempted.\n");exit(1);}
