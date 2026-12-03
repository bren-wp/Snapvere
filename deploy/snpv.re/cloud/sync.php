<?php
// Snapvere by Brendigo
declare(strict_types=1);
const CLOUD_SYNC_BLOCK = 262144;

function cloud_sync_manifest(string $directory, string $id): array {
    $record = cloud_json_file($directory.'/'.$id.'.sync');
    if (($record['id'] ?? '') !== $id || !is_int($record['size'] ?? null)
        || $record['size'] < 1 || $record['size'] > CLOUD_MAX_FILE
        || !is_string($record['sha256'] ?? null) || !preg_match('/\A[0-9a-f]{64}\z/D', $record['sha256'])
        || !cloud_sync_name($record['name'] ?? null)) throw new RuntimeException('Invalid sync manifest');
    return $record;
}
function cloud_sync_name(mixed $name): bool {
    return is_string($name) && strlen($name) >= 1 && strlen($name) <= 240
        && !preg_match('/[\x00-\x1f\x7f\/\\\\]/', $name) && preg_match('//u', $name) === 1;
}
function cloud_sync_size(string $path): int {
    clearstatcache(true, $path);
    if (is_link($path)) throw new RuntimeException('Redirected sync file');
    if (!file_exists($path)) return 0;
    $size = filesize($path);
    if (!is_file($path) || $size === false) throw new RuntimeException('Invalid sync file');
    return $size;
}
// Account lock serializes reservations and all legacy and sync uploads.
function cloud_reserved_usage(string $directory): int {
    $used = cloud_usage($directory);
    foreach (new DirectoryIterator($directory) as $entry) {
        if (!preg_match('/\A([0-9a-f]{32})\.sync\z/D', $entry->getFilename(), $m)) continue;
        $record = cloud_sync_manifest($directory, $m[1]);
        $actual = cloud_sync_size($directory.'/'.$m[1].'.part') + cloud_sync_size($directory.'/'.$m[1].'.blob');
        $used += max(0, $record['size'] - $actual);
    }
    return $used;
}
function cloud_item_count(string $directory): int {
    $ids = [];
    foreach (new DirectoryIterator($directory) as $entry) {
        if (preg_match('/\A([0-9a-f]{32})\.(json|blob|part|sync|meta|deleted|trash)\z/D', $entry->getFilename(), $m)) $ids[$m[1]] = true;
    }
    return count($ids);
}
function cloud_sync_status(string $directory, string $id, array $record): array {
    if (file_exists($directory.'/'.$id.'.deleted') || is_link($directory.'/'.$id.'.deleted'))
        cloud_reply(409, ['error'=>'Deletion recovery required']);
    if (file_exists($directory.'/'.$id.'.trash') || is_link($directory.'/'.$id.'.trash'))
        cloud_reply(409, ['error'=>'Restore this item from Cloud Trash before syncing']);
    $meta = $directory.'/'.$id.'.json';
    if (file_exists($meta) || is_link($meta)) {
        $current = cloud_meta($directory, $id);
        if ($current['size'] !== $record['size'] || !hash_equals($current['sha256'], $record['sha256']))
            cloud_reply(409, ['error'=>'Sync identity conflict']);
        // Verify current bytes, not just cached metadata, before reporting success.
        $digest = hash_file('sha256', $directory.'/'.$id.'.blob');
        if (!is_string($digest) || !hash_equals($record['sha256'], $digest)) cloud_reply(409, ['error'=>'Stored media integrity check failed']);
        return ['id'=>$id,'offset'=>$record['size'],'complete'=>true,'sha256'=>$record['sha256']];
    }
    $part = cloud_sync_size($directory.'/'.$id.'.part');
    $blob = cloud_sync_size($directory.'/'.$id.'.blob');
    if (($part > 0 && $blob > 0) || $part + $blob > $record['size']) throw new RuntimeException('Ambiguous sync staging');
    return ['id'=>$id,'offset'=>$part+$blob,'complete'=>false,'sha256'=>$record['sha256']];
}
function cloud_sync_begin(string $directory, int $quota): never {
    $raw = file_get_contents('php://input', false, null, 0, 2049);
    if (!is_string($raw) || strlen($raw) > 2048) cloud_reply(400, ['error'=>'Invalid manifest']);
    try { $record = json_decode($raw, true, 4, JSON_THROW_ON_ERROR); }
    catch (Throwable $error) { cloud_reply(400, ['error'=>'Invalid manifest']); }
    if (!is_array($record) || !cloud_sync_name($record['name'] ?? null) || !is_int($record['size'] ?? null)
        || $record['size'] < 1 || $record['size'] > CLOUD_MAX_FILE || !is_string($record['sha256'] ?? null)
        || !preg_match('/\A[0-9a-f]{64}\z/D', $record['sha256'])) cloud_reply(400, ['error'=>'Invalid manifest']);
    // Stable content identity within this account; identical bytes under a
    // different name reuse the first successful upload rather than duplicate it.
    $id = substr(hash('sha256', 'snapvere-sync-v1:'.$record['sha256']), 0, 32);
    $record = ['id'=>$id,'name'=>$record['name'],'size'=>$record['size'],'sha256'=>$record['sha256']];
    $path = $directory.'/'.$id.'.sync';
    if (file_exists($path) || is_link($path)) {
        $existing = cloud_sync_manifest($directory, $id);
        if ($existing['size'] !== $record['size'] || !hash_equals($existing['sha256'], $record['sha256']))
            cloud_reply(409, ['error'=>'Sync identity conflict']);
        cloud_reply(200, cloud_sync_status($directory, $id, $existing));
    }
    if (file_exists($directory.'/'.$id.'.json') || is_link($directory.'/'.$id.'.json'))
        cloud_reply(200, cloud_sync_status($directory, $id, $record));
    foreach (['.part','.blob','.meta','.deleted','.trash'] as $suffix) {
        if (file_exists($directory.'/'.$id.$suffix) || is_link($directory.'/'.$id.$suffix)) cloud_reply(409, ['error'=>'Sync recovery required']);
    }
    $used = cloud_reserved_usage($directory);
    $free = disk_free_space($directory);
    if ($used > $quota || $record['size'] > $quota-$used || $free === false
        || $free < $record['size']+CLOUD_HEADROOM || cloud_item_count($directory) >= CLOUD_MAX_FILES)
        cloud_reply(507, ['error'=>'Storage limit']);
    cloud_write_json($path, $record);
    cloud_reply(200, cloud_sync_status($directory, $id, $record));
}
function cloud_sync_chunk(string $directory, int $quota, string $id): never {
    if (!cloud_id($id) || !is_file($directory.'/'.$id.'.sync')) cloud_reply(404, ['error'=>'Sync unavailable']);
    $record = cloud_sync_manifest($directory, $id);
    $status = cloud_sync_status($directory, $id, $record);
    if ($status['complete']) cloud_reply(200, $status);
    if (cloud_reserved_usage($directory) > $quota) cloud_reply(507, ['error'=>'Storage limit']);
    $offset = $_SERVER['HTTP_X_SYNC_OFFSET'] ?? '';
    $length = $_SERVER['CONTENT_LENGTH'] ?? '';
    if (!preg_match('/\A[0-9]{1,10}\z/D', $offset) || !preg_match('/\A[0-9]{1,6}\z/D', $length))
        cloud_reply(400, ['error'=>'Invalid chunk']);
    $offset = (int)$offset; $length = (int)$length;
    if ($offset !== $status['offset']) cloud_reply(409, ['error'=>'Offset changed','offset'=>$status['offset']]);
    if ($length < 1 || $length > CLOUD_SYNC_BLOCK || $length > $record['size']-$offset)
        cloud_reply(400, ['error'=>'Invalid chunk size']);
    $bytes = file_get_contents('php://input', false, null, 0, CLOUD_SYNC_BLOCK+1);
    if (!is_string($bytes) || strlen($bytes) !== $length) cloud_reply(400, ['error'=>'Incomplete chunk']);
    $path = $directory.'/'.$id.'.part';
    if (is_link($path)) throw new RuntimeException('Redirected stage');
    $file = fopen($path, $offset === 0 && !file_exists($path) ? 'xb' : 'ab');
    if (!$file) throw new RuntimeException('Stage unavailable');
    try {
        $stat = fstat($file);
        if (!$stat || $stat['size'] !== $offset || !chmod($path, 0600)) throw new RuntimeException('Stage changed');
        cloud_write_all($file, $bytes);
        if (!fflush($file) || !fsync($file)) throw new RuntimeException('Stage sync failed');
    } finally { fclose($file); }
    cloud_reply(200, cloud_sync_status($directory, $id, $record));
}
function cloud_sync_finish(string $directory, int $quota, string $id): never {
    if (!cloud_id($id) || !is_file($directory.'/'.$id.'.sync')) cloud_reply(404, ['error'=>'Sync unavailable']);
    $record = cloud_sync_manifest($directory, $id);
    $status = cloud_sync_status($directory, $id, $record);
    if ($status['complete']) cloud_reply(200, $status);
    if (cloud_reserved_usage($directory) > $quota) cloud_reply(507, ['error'=>'Storage limit']);
    if ($status['offset'] !== $record['size']) cloud_reply(409, ['error'=>'Sync incomplete','offset'=>$status['offset']]);
    $part = $directory.'/'.$id.'.part'; $blob = $directory.'/'.$id.'.blob';
    $source = file_exists($blob) ? $blob : $part;
    $digest = hash_file('sha256', $source);
    if (!is_string($digest) || !hash_equals($record['sha256'], $digest)) cloud_reply(409, ['error'=>'Sync integrity check failed']);
    $mime = (new finfo(FILEINFO_MIME_TYPE))->file($source);
    if (!in_array($mime, ['image/png','image/jpeg','image/webp','image/gif','video/mp4'], true)) cloud_reply(415, ['error'=>'Unsupported media']);
    $meta = $directory.'/'.$id.'.json';
    // Store metadata intent first, recover a verified blob if interrupted
    // after publishing it. Metadata is the visibility boundary.
    $temporary = $directory.'/'.$id.'.meta';
    $final = $record + ['mime'=>$mime,'created'=>time()];
    if (file_exists($temporary) || is_link($temporary)) {
        $previous = cloud_json_file($temporary);
        foreach (['id','name','size','sha256','mime'] as $key) {
            if (($previous[$key] ?? null) !== $final[$key]) throw new RuntimeException('Sync metadata conflict');
        }
    } else cloud_write_json($temporary, $final);
    if ($source === $part && (file_exists($blob) || is_link($blob) || !rename($part, $blob))) throw new RuntimeException('Sync publish failed');
    if (file_exists($meta) || is_link($meta) || !rename($temporary, $meta)) throw new RuntimeException('Sync catalog publish failed');
    cloud_reply(200, cloud_sync_status($directory, $id, $record));
}
// Explicitly discard an incomplete transfer, never a published media file.
function cloud_sync_abort(string $directory, string $id): never {
    if (!cloud_id($id) || !is_file($directory.'/'.$id.'.sync')) cloud_reply(404, ['error'=>'Sync unavailable']);
    cloud_sync_manifest($directory, $id);
    foreach (['.json','.blob','.meta','.deleted','.trash'] as $suffix) {
        if (file_exists($directory.'/'.$id.$suffix) || is_link($directory.'/'.$id.$suffix)) cloud_reply(409, ['error'=>'Published or recovery data retained']);
    }
    $part = $directory.'/'.$id.'.part';
    if (is_link($part) || (file_exists($part) && (!is_file($part) || !unlink($part)))) throw new RuntimeException('Stage cleanup failed');
    if (!unlink($directory.'/'.$id.'.sync')) throw new RuntimeException('Manifest cleanup failed');
    cloud_reply(200, ['aborted'=>true]);
}
