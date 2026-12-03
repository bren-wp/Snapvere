<?php
// Snapvere by Brendigo
declare(strict_types=1);
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
require __DIR__.'/core.php';
require __DIR__.'/enrollment.php';
try {
    $quota = filter_var($argv[1] ?? '', FILTER_VALIDATE_INT, ['options'=>['min_range'=>1]]);
    if ($quota === false) throw new RuntimeException('Usage: provision.php quota_bytes');
    $mode = $argv[2] ?? '';
    if (!in_array($mode, ['', '--invite'], true)) throw new RuntimeException('Invalid provisioning mode');
    $root = cloud_root();
    $created = cloud_provision($root, $quota, $mode==='--invite');
    // Never log this bearer capability to the web server or put it in a URL.
    echo $created['token'].PHP_EOL;
} catch (Throwable $error) { fwrite(STDERR, "Cloud provisioning failed\n"); exit(1); }
