<?php
// Snapvere by Brendigo
declare(strict_types=1);
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
require __DIR__.'/core.php';
require __DIR__.'/accounts.php';
try {
    // Managed accounts only; legacy accounts migrate when changing their token.
    // No payment is inferred. An operator sets entitlement after verified payment.
    $id = $argv[1] ?? '';
    $action = $argv[2] ?? '';
    if (!cloud_id($id) || !in_array($action, ['entitlement','suspend','resume'], true)) throw new RuntimeException('Invalid operation');
    $directory = cloud_root().'/account-'.$id;
    if (is_link($directory) || !is_dir($directory) || (fileperms($directory)&0077)!==0) throw new RuntimeException('Invalid account');
    $lock = cloud_lock($directory);
    $state = cloud_read_access($directory);
    if ($state === null) throw new RuntimeException('Account must be activated or migrated first');
    if ($action === 'entitlement') {
        $quota = filter_var($argv[3] ?? '', FILTER_VALIDATE_INT, ['options'=>['min_range'=>1]]);
        $expires = filter_var($argv[4] ?? '', FILTER_VALIDATE_INT, ['options'=>['min_range'=>0]]);
        if ($quota === false || $expires === false) throw new RuntimeException('Invalid entitlement');
        $state['quota'] = $quota;
        $state['expires'] = $expires;
    } else {
        $state['suspended'] = $action === 'suspend';
    }
    cloud_write_access($directory, $state);
    echo "Account updated\n";
} catch (Throwable $error) { fwrite(STDERR, "Account management failed\n"); exit(1); }
