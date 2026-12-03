<?php
// Snapvere by Brendigo
declare(strict_types=1);
require __DIR__.'/core.php';
cloud_headers();
if (!cloud_tls()) cloud_reply(403, ['error'=>'HTTPS required']);
try { $root = cloud_root(); } catch (Throwable $error) { cloud_reply(503, ['error'=>'Cloud unavailable']); }
try {
    [$directory, $quota] = cloud_account($root);
    $lock = fopen($directory.'/lock', 'c');
    if (!$lock || !flock($lock, LOCK_EX | LOCK_NB)) cloud_reply(409, ['error'=>'Account busy']);
    $action = $_GET['action'] ?? '';
    $id = $_GET['id'] ?? '';
    $method = $_SERVER['REQUEST_METHOD'] ?? '';
    if (!is_string($action) || !is_string($id)) cloud_reply(400, ['error'=>'Invalid request']);
    if ($action === 'list' && $method === 'GET') cloud_list($directory, $quota);
    if ($action === 'upload' && $method === 'PUT') cloud_upload($directory, $quota);
    if ($action === 'download' && $method === 'GET') cloud_download($directory, $id);
    if ($action === 'delete' && $method === 'DELETE') cloud_delete($directory, $id);
    cloud_reply(405, ['error'=>'Unsupported request']);
} catch (Throwable $error) {
    // Do not expose paths, credentials or exception details to the browser.
    cloud_reply(500, ['error'=>'Cloud operation failed']);
}
