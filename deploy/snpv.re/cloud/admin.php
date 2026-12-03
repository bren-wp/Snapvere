<?php
// Snapvere by Brendigo
declare(strict_types=1);
require __DIR__.'/core.php';
require __DIR__.'/accounts.php';

cloud_headers();
header("Content-Security-Policy: default-src 'none'; style-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
header('Content-Type: text/html; charset=utf-8');
header('X-Robots-Tag: noindex, nofollow, noarchive');

function admin_escape(string $value): string {
    return htmlspecialchars($value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}
function admin_fail(int $status, string $message): never {
    http_response_code($status);
    echo admin_escape($message);
    exit;
}
$config = getenv('SNAPVERE_CLOUD_ADMIN_TOKEN_HASH');
if (!cloud_tls() || !is_string($config) || !preg_match('/\A[0-9a-f]{64}\z/D', $config)) {
    admin_fail(404, 'Unavailable');
}
$user = $_SERVER['PHP_AUTH_USER'] ?? '';
$secret = $_SERVER['PHP_AUTH_PW'] ?? '';
if ($user !== 'admin' || !is_string($secret) || !preg_match('/\A[0-9a-f]{64}\z/D', $secret)
    || !hash_equals($config, hash('sha256', $secret))) {
    header('WWW-Authenticate: Basic realm="Snapvere Cloud administration", charset="UTF-8"');
    admin_fail(401, 'Authorization required');
}
$csrf = hash_hmac('sha256', 'snapvere-admin-form-v1', $secret);
unset($secret, $config);
$method = $_SERVER['REQUEST_METHOD'] ?? '';
if (!in_array($method, ['GET','POST'], true)) admin_fail(405, 'Method not allowed');

function admin_directory(string $root, string $id): string {
    if (!cloud_id($id)) throw new RuntimeException('Invalid account');
    $dir = $root.'/account-'.$id;
    if (is_link($dir) || !is_dir($dir) || (fileperms($dir)&0077)!==0) throw new RuntimeException('Invalid account');
    return $dir;
}
function admin_summary(string $dir): array {
    $state = cloud_read_access($dir);
    $counts = ['media'=>0,'pending'=>0,'recovery'=>0];
    foreach (new DirectoryIterator($dir) as $entry) {
        if ($entry->isDot()) continue;
        if ($entry->isLink() || !$entry->isFile()) throw new RuntimeException('Unexpected account entry');
        $name = $entry->getFilename();
        if (preg_match('/\A[0-9a-f]{32}\.json\z/D', $name)) $counts['media']++;
        if (preg_match('/\A[0-9a-f]{32}\.part\z/D', $name)) $counts['pending']++;
        if (preg_match('/\A[0-9a-f]{32}\.deleted\z/D', $name)) $counts['recovery']++;
    }
    return $counts + [
        'used'=>cloud_usage($dir),
        'status'=>$state === null ? 'Legacy or invitation' : ($state['suspended'] ? 'Suspended' : (cloud_upload_allowed($state) ? 'Active' : 'Expired')),
        'quota'=>$state['quota'] ?? null, 'expires'=>$state['expires'] ?? null,
        'billing'=>$state !== null && array_key_exists('billing', $state), 'managed'=>$state !== null,
        'suspended'=>$state['suspended'] ?? false,
    ];
}
try {
    $root = cloud_root();
    if ($method === 'POST') {
        $sent = $_POST['csrf'] ?? '';
        if (!is_string($sent) || !hash_equals($csrf, $sent)) admin_fail(403, 'Invalid request authorization');
        $id = $_POST['account'] ?? '';
        $action = $_POST['action'] ?? '';
        if (!is_string($id) || !in_array($action, ['suspend','resume','entitlement'], true)) admin_fail(400, 'Invalid operation');
        $dir = admin_directory($root, $id);
        $lock = cloud_lock($dir);
        try {
            $state = cloud_read_access($dir);
            if ($state === null) admin_fail(409, 'Account must be activated or migrated first');
            if ($action === 'entitlement') {
                // Billing-provider reconciliation remains authoritative.
                if (array_key_exists('billing', $state)) admin_fail(409, 'Provider-managed entitlement');
                $quota = filter_var($_POST['quota'] ?? '', FILTER_VALIDATE_INT, ['options'=>['min_range'=>1]]);
                $expires = filter_var($_POST['expires'] ?? '', FILTER_VALIDATE_INT, ['options'=>['min_range'=>0]]);
                if ($quota === false || $expires === false) admin_fail(400, 'Invalid entitlement');
                if ($quota < cloud_usage($dir)) admin_fail(409, 'Quota below existing stored bytes');
                $state['quota'] = $quota;
                $state['expires'] = $expires;
            } else {
                $state['suspended'] = $action === 'suspend';
            }
            cloud_write_access($dir, $state);
            // No bearer tokens, media names, or billing identifiers in this log.
            error_log('Snapvere Cloud admin action: '.$action.' account='.$id);
        } finally { flock($lock, LOCK_UN); fclose($lock); }
        header('Location: admin.php', true, 303);
        exit;
    }
    $filter = $_GET['account'] ?? '';
    if (!is_string($filter) || ($filter !== '' && !cloud_id($filter))) admin_fail(400, 'Invalid account filter');
    $page = filter_var($_GET['page'] ?? '1', FILTER_VALIDATE_INT, ['options'=>['min_range'=>1,'max_range'=>10000]]);
    if ($page === false) admin_fail(400, 'Invalid page');
    $ids = [];
    foreach (new DirectoryIterator($root) as $entry) {
        if (!preg_match('/\Aaccount-([0-9a-f]{32})\z/D', $entry->getFilename(), $m)) continue;
        if ($filter !== '' && $filter !== $m[1]) continue;
        $ids[] = $m[1];
        if (count($ids)>10000) throw new RuntimeException('Account listing limit');
    }
    sort($ids, SORT_STRING);
    $rows = [];
    foreach (array_slice($ids, ($page-1)*25, 25) as $id) {
        try {
            $dir = admin_directory($root, $id);
            // Inventory uses the account lock without blocking active transfers.
            $path = $dir.'/lock';
            if (is_link($path)) throw new RuntimeException('Invalid lock');
            $lock = fopen($path, 'c');
            if (!$lock || !flock($lock, LOCK_EX | LOCK_NB)) {
                if ($lock) fclose($lock);
                $rows[$id] = ['error'=>'Account busy; refresh to retry'];
                continue;
            }
            try { $rows[$id] = admin_summary($dir); }
            finally { flock($lock, LOCK_UN); fclose($lock); }
        } catch (Throwable $error) { $rows[$id] = ['error'=>'Account requires operator review']; }
    }
} catch (Throwable $error) { admin_fail(503, 'Administration unavailable'); }
?>
<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Snapvere Cloud | Administration</title><link rel="stylesheet" href="cloud.css"></head>
<body><main><a href="/cloud/">SNAPVERE CLOUD</a><h1>Administration</h1>
<p>Private account administration. Local Snapvere features remain free and independent.</p>
<section><h2>Accounts</h2><p><?= count($ids) ?> matching accounts · Page <?= $page ?></p>
<form method="get" action="admin.php"><label for="account">Search by exact account ID</label>
<input id="account" name="account" value="<?= admin_escape($filter) ?>" maxlength="32"><button>Search</button></form>
<?php foreach ($rows as $id=>$row): ?>
<article><strong><?= admin_escape($id) ?></strong>
<?php if (isset($row['error'])): ?><p><?= admin_escape($row['error']) ?></p>
<?php else: ?>
<p>Status: <?= admin_escape($row['status']) ?> · <?= $row['billing'] ? 'Provider billing attached' : 'Manual or legacy entitlement' ?></p>
<small>Stored bytes: <?= $row['used'] ?> · Quota bytes: <?= $row['quota'] ?? 'Unknown' ?> · Media: <?= $row['media'] ?> · Upload stages: <?= $row['pending'] ?> · Recovery markers: <?= $row['recovery'] ?></small>
<small>Entitlement expiry: <?= $row['expires'] === null ? 'Unknown' : ($row['expires'] === 0 ? 'No expiry' : admin_escape(gmdate('Y-m-d H:i:s', $row['expires']).' UTC')) ?></small>
<?php if ($row['managed']): ?>
<form method="post" action="admin.php">
<input type="hidden" name="csrf" value="<?= admin_escape($csrf) ?>"><input type="hidden" name="account" value="<?= admin_escape($id) ?>">
<button name="action" value="<?= $row['suspended'] ? 'resume' : 'suspend' ?>"><?= $row['suspended'] ? 'Resume access' : 'Suspend access (retain media)' ?></button></form>
<?php if (!$row['billing']): ?>
<form method="post" action="admin.php">
<input type="hidden" name="csrf" value="<?= admin_escape($csrf) ?>"><input type="hidden" name="account" value="<?= admin_escape($id) ?>">
<label for="q-<?= $id ?>">Quota (bytes)</label><input id="q-<?= $id ?>" name="quota" type="number" min="1" required value="<?= $row['quota'] ?>">
<label for="e-<?= $id ?>">Expiry (Unix UTC seconds, 0 for no expiry)</label><input id="e-<?= $id ?>" name="expires" type="number" min="0" required value="<?= $row['expires'] ?>">
<button name="action" value="entitlement">Save manual entitlement</button></form>
<?php endif; endif; endif; ?></article>
<?php endforeach; ?>
<nav aria-label="Account pages"><?php if ($page>1): ?><a href="?page=<?= $page-1 ?>&amp;account=<?= admin_escape($filter) ?>">Previous</a> <?php endif; ?>
<?php if (count($ids)>$page*25): ?><a href="?page=<?= $page+1 ?>&amp;account=<?= admin_escape($filter) ?>">Next</a><?php endif; ?></nav>
</section></main></body></html>
