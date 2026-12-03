<?php
// Snapvere by Brendigo
declare(strict_types=1);
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
require __DIR__.'/core.php';
try {
    $quota = filter_var($argv[1] ?? '', FILTER_VALIDATE_INT, ['options'=>['min_range'=>1]]);
    if ($quota === false) throw new RuntimeException('Usage: provision.php quota_bytes');
    $mode = $argv[2] ?? '';
    if (!in_array($mode, ['', '--invite'], true)) throw new RuntimeException('Invalid provisioning mode');
    $root = cloud_root();
    $token = bin2hex(random_bytes(32));
    $account = bin2hex(random_bytes(16));
    $directory = $root.'/account-'.$account;
    if (!mkdir($directory, 0700)) throw new RuntimeException('Cannot create account');
    $record = ['account'=>$account,'quota'=>$quota];
    if ($mode === '--invite') {
        $record['kind'] = 'invite';
        $record['expires'] = time() + 86400;
    }
    cloud_write_json($root.'/token-'.hash('sha256', $token).'.json', $record);
    // Never log this bearer capability to the web server or put it in a URL.
    echo $token.PHP_EOL;
} catch (Throwable $error) { fwrite(STDERR, "Cloud provisioning failed\n"); exit(1); }
