<?php
// Snapvere by Brendigo
declare(strict_types=1);
require __DIR__.'/core.php';
require __DIR__.'/accounts.php';
require __DIR__.'/operator.php';
require __DIR__.'/enrollment.php';
require __DIR__.'/billing.php';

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
if (!cloud_tls()) admin_fail(404, 'Unavailable');
try { $operators=cloud_operator_config(); }
catch (Throwable $error) { admin_fail(503, 'Administration unavailable'); }
if (!$operators) admin_fail(404, 'Unavailable');
$user=$_SERVER['PHP_AUTH_USER'] ?? '';
$secret=$_SERVER['PHP_AUTH_PW'] ?? '';
$operator=is_string($user) ? ($operators[$user] ?? null) : null;
if ($operator===null || !is_string($secret) || !preg_match('/\A[0-9a-f]{64}\z/D',$secret)
    || !hash_equals($operator['hash'],hash('sha256',$secret))) {
    header('WWW-Authenticate: Basic realm="Snapvere Cloud administration", charset="UTF-8"');
    admin_fail(401,'Authorization required');
}
$role=$operator['role'];
$csrf=hash_hmac('sha256','snapvere-admin-form-v2:'.$user,$secret);
unset($secret,$operators,$operator);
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
        'billingSummary'=>$state===null ? null : cloud_billing_summary($state),
        'suspended'=>$state['suspended'] ?? false,
        'history'=>$state===null ? [] : cloud_operator_history($state),
    ];
}
try {
    $root = cloud_root();
    $created=null;
    if ($method === 'POST') {
        $sent = $_POST['csrf'] ?? '';
        if (!is_string($sent) || !hash_equals($csrf, $sent)) admin_fail(403, 'Invalid request authorization');
        $action=$_POST['action'] ?? '';
        if (!is_string($action) || !in_array($action,['invite','suspend','resume','entitlement','billing_refresh'],true)) admin_fail(400,'Invalid operation');
        if (!cloud_operator_can($role,$action)) admin_fail(403,'Insufficient permissions');
        if ($action==='invite') {
            $quota=filter_var($_POST['quota'] ?? '',FILTER_VALIDATE_INT,['options'=>['min_range'=>1]]);
            if ($quota===false) admin_fail(400,'Invalid quota');
            $created=cloud_provision($root,$quota,true,true);
            error_log('Snapvere Cloud admin action: invite actor='.$user.' account='.$created['account']);
            // Respond directly, never put the one-time token in a URL.
            // Replaying the request creates a different unactivated account.
        } else {
            $id=$_POST['account'] ?? '';
            if (!is_string($id)) admin_fail(400,'Invalid account');
            $dir=admin_directory($root,$id);
            $lock=cloud_lock($dir);
            try {
                $state=cloud_read_access($dir);
                if ($state===null) admin_fail(409,'Account must be activated or migrated first');
                try {
                    if ($action==='billing_refresh') {
                        $config=cloud_billing_config();
                        if ($config===null) admin_fail(503,'Billing unavailable');
                        if (cloud_billing_state($state)===null) admin_fail(409,'No provider billing attached');
                        cloud_billing_reconcile($config,$dir,$id,$state);
                    } else {
                        cloud_operator_update($dir,$state,$user,$action,$_POST['quota'] ?? null,$_POST['expires'] ?? null);
                    }
                } catch (InvalidArgumentException $error) { admin_fail(400,$error->getMessage()); }
                catch (DomainException $error) { admin_fail(409,$error->getMessage()); }
                error_log('Snapvere Cloud admin action: '.$action.' actor='.$user.' account='.$id);
            } finally { flock($lock,LOCK_UN); fclose($lock); }
            header('Location: admin.php',true,303);
            exit;
        }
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
<p>Operator: <?= admin_escape($user) ?> · Role: <?= admin_escape($role) ?></p>
<?php if ($created!==null): ?>
<section><h2>Invitation created</h2><p>Share this one-use invitation securely with its intended recipient. It expires in 24 hours and grants no upload entitlement until payment or manual authorization.</p>
<p>Account: <?= admin_escape($created['account']) ?></p><label for="invitation">Invitation token (shown once)</label>
<input id="invitation" readonly value="<?= admin_escape($created['token']) ?>"><p><a href="admin.php">Return to accounts</a></p></section>
<?php endif; ?>
<?php if (cloud_operator_can($role,'invite')): ?>
<section><h2>Invite customer</h2><p>Create an upload-disabled account that can activate and purchase storage.</p>
<form method="post" action="admin.php"><input type="hidden" name="csrf" value="<?= admin_escape($csrf) ?>">
<label for="invite-quota">Initial storage quota (bytes)</label><input id="invite-quota" name="quota" type="number" min="1" required>
<button name="action" value="invite">Create 24-hour invitation</button></form></section>
<?php endif; ?>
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
<?php if ($row['billing'] && cloud_operator_can($role,'billing_refresh')): ?>
<?php if ($row['billingSummary']!==null): $summary=$row['billingSummary']; ?>
<p>Provider subscription: <?= admin_escape($summary['status']) ?> · Last verified <?= admin_escape(gmdate('Y-m-d H:i:s',$summary['checkedAt']).' UTC') ?><?= $summary['cancelAtPeriodEnd'] ? ' · Ends at period close' : '' ?></p>
<?php if ($summary['invoice']!==null): $invoice=$summary['invoice']; ?>
<small>Latest invoice: <?= admin_escape($invoice['status']) ?> · Paid <?= $invoice['amountPaid'] ?> / Due <?= $invoice['amountDue'] ?> minor units (<?= admin_escape(strtoupper($invoice['currency'])) ?>)</small>
<?php endif; else: ?><p>Provider status has not been verified yet.</p><?php endif; ?>
<?php if (cloud_billing_config()!==null): ?>
<form method="post" action="admin.php">
<input type="hidden" name="csrf" value="<?= admin_escape($csrf) ?>"><input type="hidden" name="account" value="<?= admin_escape($id) ?>">
<button name="action" value="billing_refresh">Refresh provider subscription</button></form>
<?php endif; endif; ?>
<?php if (cloud_operator_can($role,'suspend')): ?>
<form method="post" action="admin.php">
<input type="hidden" name="csrf" value="<?= admin_escape($csrf) ?>"><input type="hidden" name="account" value="<?= admin_escape($id) ?>">
<button name="action" value="<?= $row['suspended'] ? 'resume' : 'suspend' ?>"><?= $row['suspended'] ? 'Resume access' : 'Suspend access (retain media)' ?></button></form>
<?php endif; ?>
<?php if (!$row['billing'] && cloud_operator_can($role,'entitlement')): ?>
<form method="post" action="admin.php">
<input type="hidden" name="csrf" value="<?= admin_escape($csrf) ?>"><input type="hidden" name="account" value="<?= admin_escape($id) ?>">
<label for="q-<?= $id ?>">Quota (bytes)</label><input id="q-<?= $id ?>" name="quota" type="number" min="1" required value="<?= $row['quota'] ?>">
<label for="e-<?= $id ?>">Expiry (Unix UTC seconds, 0 for no expiry)</label><input id="e-<?= $id ?>" name="expires" type="number" min="0" required value="<?= $row['expires'] ?>">
<button name="action" value="entitlement">Save manual entitlement</button></form>
<?php endif; ?>
<?php if ($row['history']): ?><details><summary>Recent operator history (last 20)</summary>
<?php foreach (array_reverse($row['history']) as $event): ?>
<p><?= admin_escape(gmdate('Y-m-d H:i:s',$event['at']).' UTC') ?> · <?= admin_escape($event['actor']) ?> · <?= admin_escape($event['action']) ?> · Quota <?= $event['quota'] ?> · Expiry <?= $event['expires'] ?> · <?= $event['suspended'] ? 'Suspended' : 'Not suspended' ?></p>
<?php endforeach; ?></details><?php endif; ?>
<?php endif; endif; ?></article>
<?php endforeach; ?>
<nav aria-label="Account pages"><?php if ($page>1): ?><a href="?page=<?= $page-1 ?>&amp;account=<?= admin_escape($filter) ?>">Previous</a> <?php endif; ?>
<?php if (count($ids)>$page*25): ?><a href="?page=<?= $page+1 ?>&amp;account=<?= admin_escape($filter) ?>">Next</a><?php endif; ?></nav>
</section></main></body></html>
