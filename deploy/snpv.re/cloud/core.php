<?php
// Snapvere by Brendigo
declare(strict_types=1);
const CLOUD_MAX_FILE = 2147483648;
const CLOUD_MAX_FILES = 1000;
const CLOUD_HEADROOM = 67108864;
const CLOUD_MAX_RECORD_BYTES = 16384;

function cloud_root(): string {
    $configured = getenv('SNAPVERE_CLOUD_STORAGE');
    if (!is_string($configured) || $configured === '' || is_link($configured)) {
        throw new RuntimeException('Cloud disabled');
    }
    $root = realpath($configured);
    $web = realpath(dirname(__DIR__));
    $doc = realpath($_SERVER['DOCUMENT_ROOT'] ?? dirname(__DIR__));
    if (!$root || !$web || !is_dir($root) || (fileperms($root) & 0077) !== 0) {
        throw new RuntimeException('Cloud storage unavailable');
    }
    foreach (array_filter([$web, $doc]) as $public) {
        if ($root === $public || str_starts_with($root, $public.DIRECTORY_SEPARATOR)
            || str_starts_with($public, $root.DIRECTORY_SEPARATOR)) {
            throw new RuntimeException('Cloud storage is not private');
        }
    }
    return $root;
}
function cloud_id(string $id): bool {
    return preg_match('/\A[0-9a-f]{32}\z/D', $id) === 1;
}
function cloud_json_file(string $path): array {
    // Enforce the limit on the read itself, not just a cached stat.
    clearstatcache(true,$path);
    if (is_link($path) || !is_file($path) || filesize($path) > CLOUD_MAX_RECORD_BYTES) {
        throw new RuntimeException('Invalid cloud record');
    }
    $raw = file_get_contents($path,false,null,0,CLOUD_MAX_RECORD_BYTES+1);
    if (!is_string($raw)||strlen($raw)>CLOUD_MAX_RECORD_BYTES)
        throw new RuntimeException('Cannot read cloud record');
    $data = json_decode($raw, true, 12, JSON_THROW_ON_ERROR);
    if (!is_array($data)) throw new RuntimeException('Invalid cloud record');
    return $data;
}
function cloud_write_all($file, string $bytes): void {
    $offset = 0;
    $length = strlen($bytes);
    while ($offset < $length) {
        $n = fwrite($file, substr($bytes, $offset));
        if (!$n) throw new RuntimeException('Cloud write failed');
        $offset += $n;
    }
}
function cloud_write_json(string $path, array $data): void {
    // Never publish a state that the corresponding reader cannot reopen.
    // Validate before creating a temporary file or reserving a record name.
    $encoded=json_encode($data,JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE,12);
    if (strlen($encoded)>CLOUD_MAX_RECORD_BYTES)
        throw new RuntimeException('Cloud record capacity exceeded');
    $file = fopen($path, 'xb');
    if (!$file) throw new RuntimeException('Cloud record collision');
    try {
        if (!chmod($path, 0600)) throw new RuntimeException('Cloud permissions failed');
        cloud_write_all($file, $encoded);
        if (!fflush($file) || !fsync($file)) throw new RuntimeException('Cloud sync failed');
    } finally { fclose($file); }
}
function cloud_headers(): void {
    header('Cache-Control: no-store');
    header('X-Content-Type-Options: nosniff');
    header('X-Frame-Options: DENY');
    header('Referrer-Policy: no-referrer');
    header('X-Robots-Tag: noindex, nofollow, noarchive');
    header("Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; connect-src 'self'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
}
function cloud_reply(int $status, array $data): never {
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($data, JSON_THROW_ON_ERROR | JSON_UNESCAPED_UNICODE);
    exit;
}
function cloud_tls(): bool {
    return ($_SERVER['HTTPS'] ?? '') === 'on' || (
        PHP_SAPI === 'cli-server' && getenv('SNAPVERE_CLOUD_TEST_HTTP') === '1'
        && ($_SERVER['REMOTE_ADDR'] ?? '') === '127.0.0.1'
    );
}
function cloud_usage(string $directory): int {
    $used = 0;
    foreach (new DirectoryIterator($directory) as $entry) {
        if ($entry->isDot()) continue;
        if ($entry->isLink() || !$entry->isFile()) throw new RuntimeException('Unexpected account entry');
        if (preg_match('/\A[0-9a-f]{32}\.(blob|part)\z/D', $entry->getFilename())) {
            $used += $entry->getSize();
        }
    }
    return $used;
}
function cloud_meta(string $directory, string $id): array {
    if (!cloud_id($id)) cloud_reply(404, ['error'=>'Unavailable']);
    $path = $directory.'/'.$id.'.json';
    if (!is_file($path) || is_link($path)) cloud_reply(404, ['error'=>'Unavailable']);
    $meta = cloud_json_file($path);
    if (($meta['id'] ?? '') !== $id || !is_string($meta['name'] ?? null)
        || !is_int($meta['size'] ?? null) || $meta['size'] < 1
        || !is_string($meta['sha256'] ?? null)
        || !preg_match('/\A[0-9a-f]{64}\z/D', $meta['sha256'])) {
        throw new RuntimeException('Invalid media record');
    }
    $blob = $directory.'/'.$id.'.blob';
    if (is_link($blob) || !is_file($blob) || filesize($blob) !== $meta['size']) {
        throw new RuntimeException('Media unavailable');
    }
    return $meta;
}
// A delete marker represents explicit user consent from an earlier request.
// If the original still exists, roll back visibility only after its full
// digest is verified. Never destroy ambiguous or changed media on recovery.
function cloud_reconcile_deletions(string $directory): int {
    $pending = 0;
    foreach (new DirectoryIterator($directory) as $entry) {
        if (!preg_match('/\A([0-9a-f]{32})\.deleted\z/D', $entry->getFilename(), $match)) continue;
        $id = $match[1];
        try {
            $marker = $directory.'/'.$id.'.deleted';
            $meta = $directory.'/'.$id.'.json';
            $blob = $directory.'/'.$id.'.blob';
            $manifest = $directory.'/'.$id.'.sync';
            $record = cloud_json_file($marker);
            if (($record['id'] ?? '')!==$id || !is_int($record['size'] ?? null) || $record['size']<1
                || !is_string($record['name'] ?? null) || !is_string($record['sha256'] ?? null)
                || !preg_match('/\A[0-9a-f]{64}\z/D',$record['sha256'])) throw new RuntimeException('Invalid deletion record');
            foreach ([$meta,$directory.'/'.$id.'.part',$directory.'/'.$id.'.meta'] as $path) {
                if (file_exists($path) || is_link($path)) throw new RuntimeException('Ambiguous deletion state');
            }
            if (is_link($blob) || is_link($manifest)) throw new RuntimeException('Redirected deletion state');
            if (file_exists($manifest)) {
                $saved = cloud_sync_manifest($directory,$id);
                if ($saved['size']!==$record['size'] || !hash_equals($saved['sha256'],$record['sha256']))
                    throw new RuntimeException('Deletion manifest conflict');
            }
            if (file_exists($blob)) {
                if (!is_file($blob) || filesize($blob)!==$record['size']) throw new RuntimeException('Deletion source changed');
                $digest=hash_file('sha256',$blob);
                if (!is_string($digest) || !hash_equals($record['sha256'],$digest)) throw new RuntimeException('Deletion source changed');
                if (!rename($marker,$meta)) throw new RuntimeException('Deletion rollback unavailable');
            } else {
                // The explicitly requested deletion already removed its blob.
                // Finish only metadata cleanup; no original bytes are removed.
                if (file_exists($manifest) && !unlink($manifest)) throw new RuntimeException('Manifest cleanup pending');
                if (!unlink($marker)) throw new RuntimeException('Deletion cleanup pending');
            }
        } catch (Throwable $error) { $pending++; }
    }
    return $pending;
}
// Optional bounded catalog projection for current clients. Legacy callers
// retain their existing response contract until the native client migrates.
function cloud_catalog_page(array $items): array {
    $limit = $_GET['limit'] ?? null;
    $offset = $_GET['offset'] ?? '0';
    $query = $_GET['q'] ?? '';
    $sort = $_GET['sort'] ?? 'created';
    if ($limit === null && !array_key_exists('limit', $_GET)
        && !array_key_exists('offset', $_GET) && !array_key_exists('q', $_GET)
        && !array_key_exists('sort', $_GET)) return ['files'=>$items];
    if (!is_string($limit) || !preg_match('/\A[1-9][0-9]{0,2}\z/D',$limit) || (int)$limit>100
        || !is_string($offset) || !preg_match('/\A(?:0|[1-9][0-9]{0,3})\z/D',$offset) || (int)$offset>CLOUD_MAX_FILES
        || !is_string($query) || strlen($query)>240 || preg_match('//u',$query)!==1
        || preg_match('/[\x00-\x1f\x7f]/',$query)
        || !in_array($sort,['created','name','size-desc','size-asc'],true))
        cloud_reply(400,['error'=>'Invalid catalog page']);
    if ($query !== '') {
        $pattern = '/'.preg_quote($query,'/').'/iu';
        $items = array_values(array_filter($items,fn(array $item)=>preg_match($pattern,$item['name'])===1));
    }
    usort($items,static function(array $a,array $b) use ($sort): int {
        $order = match($sort) {
            'name'=>strcasecmp($a['name'],$b['name']),
            'size-desc'=>$b['size']<=>$a['size'],
            'size-asc'=>$a['size']<=>$b['size'],
            default=>($b['created'] ?? 0)<=>($a['created'] ?? 0),
        };
        return $order ?: strcmp($a['id'],$b['id']);
    });
    $total=count($items); $start=(int)$offset; $length=(int)$limit;
    return ['files'=>array_slice($items,$start,$length),'total'=>$total,
        'offset'=>$start,'limit'=>$length,'nextOffset'=>$start+$length<$total?$start+$length:null];
}
function cloud_list(string $directory, int $quota): never {
    $pending = cloud_reconcile_deletions($directory);
    $files = [];
    foreach (new DirectoryIterator($directory) as $entry) {
        if (!preg_match('/\A([0-9a-f]{32})\.json\z/D', $entry->getFilename(), $m)) continue;
        if (count($files) >= CLOUD_MAX_FILES) throw new RuntimeException('Account item limit');
        $files[] = cloud_meta($directory, $m[1]);
    }
    usort($files, fn(array $a, array $b) => ($b['created'] ?? 0) <=> ($a['created'] ?? 0));
    cloud_reply(200, ['quota'=>$quota, 'used'=>cloud_usage($directory), 'recoveryPending'=>$pending]+cloud_catalog_page($files));
}
function cloud_upload(string $directory, int $quota): never {
    $length = $_SERVER['CONTENT_LENGTH'] ?? '';
    if (!is_string($length) || !preg_match('/\A[0-9]{1,10}\z/D', $length)) cloud_reply(411, ['error'=>'Length required']);
    $size = (int)$length;
    $name = rawurldecode($_SERVER['HTTP_X_FILE_NAME'] ?? '');
    if ($size < 1 || $size > CLOUD_MAX_FILE || strlen($name) < 1 || strlen($name) > 240
        || preg_match('/[\x00-\x1f\x7f\/\\\\]/', $name) || !preg_match('//u', $name)) {
        cloud_reply(400, ['error'=>'Invalid file']);
    }
    $used = cloud_reserved_usage($directory);
    $free = disk_free_space($directory);
    if ($used > $quota || $size > $quota-$used || $free === false || $free < $size+CLOUD_HEADROOM) {
        cloud_reply(507, ['error'=>'Storage limit']);
    }
    if (cloud_item_count($directory) >= CLOUD_MAX_FILES) cloud_reply(507, ['error'=>'Item limit']);
    $id = bin2hex(random_bytes(16));
    $stage = $directory.'/'.$id.'.part';
    $blob = $directory.'/'.$id.'.blob';
    $meta = $directory.'/'.$id.'.json';
    $out = fopen($stage, 'xb');
    if (!$out) throw new RuntimeException('Cloud stage unavailable');
    $in = fopen('php://input', 'rb');
    $hash = hash_init('sha256');
    $written = 0;
    try {
        if (!$in || !chmod($stage, 0600)) throw new RuntimeException('Cloud input unavailable');
        while ($written < $size) {
            $chunk = fread($in, min(65536, $size-$written));
            if ($chunk === false || $chunk === '') throw new RuntimeException('Upload interrupted');
            cloud_write_all($out, $chunk);
            hash_update($hash, $chunk);
            $written += strlen($chunk);
        }
        if (fread($in, 1) !== '' || !fflush($out) || !fsync($out)) throw new RuntimeException('Upload size or sync failed');
    } finally {
        if (is_resource($in)) fclose($in);
        fclose($out);
    }
    $mime = (new finfo(FILEINFO_MIME_TYPE))->file($stage);
    if (!in_array($mime, ['image/png','image/jpeg','image/webp','image/gif','video/mp4'], true)) {
        unlink($stage);
        cloud_reply(415, ['error'=>'Unsupported media']);
    }
    $record = ['id'=>$id, 'name'=>$name, 'size'=>$size, 'sha256'=>hash_final($hash), 'mime'=>$mime, 'created'=>time()];
    if (file_exists($blob) || is_link($blob) || !rename($stage, $blob)) throw new RuntimeException('Cloud publish failed');
    // Metadata publication makes the file visible. Interrupted artifacts stay private and quota-accounted.
    $temporary = $directory.'/'.$id.'.meta';
    cloud_write_json($temporary, $record);
    if (file_exists($meta) || is_link($meta) || !rename($temporary, $meta)) throw new RuntimeException('Cloud catalog publish failed');
    cloud_reply(201, $record);
}
// Single HTTP byte range; reject multiple or malformed ranges, not silently
// fall back to the full object. Only the hosted MP4 endpoint opts into this.
function cloud_video_range(int $size): array {
    $range=$_SERVER['HTTP_RANGE'] ?? '';
    if ($range==='') return [0,$size-1,false];
    $valid=is_string($range) && preg_match('/\Abytes=([0-9]{0,10})-([0-9]{0,10})\z/D',$range,$match)===1
        && ($match[1]!=='' || $match[2]!=='');
    if ($valid) {
        if ($match[1]==='') {
            $suffix=(int)$match[2];
            $start=max(0,$size-$suffix);
            $end=$size-1;
        } else {
            $start=(int)$match[1];
            $end=$match[2]==='' ? $size-1 : min($size-1,(int)$match[2]);
        }
        if ($start<$size && $start<=$end) return [$start,$end,true];
    }
    header('Content-Range: bytes */'.$size);
    header('Accept-Ranges: bytes');
    cloud_reply(416,['error'=>'Range unavailable']);
}
function cloud_download(string $directory, string $id, bool $preview=false, bool $video=false, $accountLock=null): never {
    $meta = cloud_meta($directory, $id);
    if ($video && (($meta['mime'] ?? '')!=='video/mp4' || $meta['size']>CLOUD_MAX_FILE))
        cloud_reply(415,['error'=>'Unsupported media']);
    [$start,$end,$partial]=$video ? cloud_video_range($meta['size']) : [0,$meta['size']-1,false];
    $file = fopen($directory.'/'.$id.'.blob', 'rb');
    if (!$file) throw new RuntimeException('Download unavailable');
    // Verify the exact open handle before sending any successful response.
    // The account lock prevents concurrent application writes/deletes.
    $before = fstat($file);
    $hash = hash_init('sha256');
    $verified = 0;
    // Keep at most 1 MiB of a requested video range from the same bytes
    // being hashed. Small seeks avoid a second disk read and cannot return
    // bytes different from those checked. Full-file integrity remains required.
    $snapshot = $video && $end-$start+1<=1048576 ? '' : null;
    while ($verified < $meta['size']) {
        $chunk = fread($file, min(65536, $meta['size'] - $verified));
        if ($chunk === false || $chunk === '') break;
        if ($snapshot!==null) {
            $from=max($start,$verified);
            $to=min($end+1,$verified+strlen($chunk));
            if ($to>$from) $snapshot.=substr($chunk,$from-$verified,$to-$from);
        }
        $verified += strlen($chunk);
        hash_update($hash, $chunk);
    }
    $after = fstat($file);
    if (!$before || !$after || $before['size'] !== $meta['size']
        || $verified !== $meta['size'] || fread($file, 1) !== ''
        || $before['size'] !== $after['size'] || $before['mtime'] !== $after['mtime']
        || !hash_equals($meta['sha256'], hash_final($hash)) || !rewind($file)) {
        fclose($file);
        cloud_reply(409, ['error'=>'Stored media integrity check failed']);
    }
    $mime=$meta['mime'] ?? '';
    if ($preview && !in_array($mime,['image/png','image/jpeg','image/webp','image/gif','video/mp4'],true)) {
        fclose($file);
        cloud_reply(415,['error'=>'Unsupported media']);
    }
    if ($video) {
        if (!is_resource($accountLock) || ($snapshot!==null ? strlen($snapshot)!==$end-$start+1 : fseek($file,$start)!==0)) {
            fclose($file);
            throw new RuntimeException('Video range unavailable');
        }
        // Keep the verified open handle. Published originals are immutable;
        // the application may unlink, but never edits their bytes in place.
        // Subsequent requests must acquire the lock and reauthorize again.
        if (!flock($accountLock,LOCK_UN)) {
            fclose($file);
            throw new RuntimeException('Video unlock failed');
        }
        header('Accept-Ranges: bytes');
        if ($partial) {
            http_response_code(206);
            header('Content-Range: bytes '.$start.'-'.$end.'/'.$meta['size']);
        }
    }
    header('Content-Type: '.($preview ? $mime : 'application/octet-stream'));
    header('Content-Disposition: '.($preview ? 'inline' : 'attachment').'; filename="snapvere-media"; filename*=UTF-8\'\''.rawurlencode($meta['name']));
    $remaining = $end-$start+1;
    header('Content-Length: '.(string)$remaining);
    if ($snapshot!==null) {
        fclose($file);
        echo $snapshot;
        exit;
    }
    while ($remaining > 0) {
        $chunk = fread($file, min(65536, $remaining));
        if ($chunk === false || $chunk === '') break;
        $remaining -= strlen($chunk);
        echo $chunk;
        if (connection_aborted()) break;
    }
    fclose($file);
    exit;
}
function cloud_delete(string $directory, string $id): never {
    cloud_meta($directory, $id);
    $meta = $directory.'/'.$id.'.json';
    $marker = $directory.'/'.$id.'.deleted';
    if (file_exists($marker) || is_link($marker) || !rename($meta, $marker)) throw new RuntimeException('Delete unavailable');
    if (!unlink($directory.'/'.$id.'.blob')) throw new RuntimeException('Delete cleanup pending');
    $manifest = $directory.'/'.$id.'.sync';
    if (is_link($manifest) || (file_exists($manifest) && !unlink($manifest))) throw new RuntimeException('Sync cleanup pending');
    if (!unlink($marker)) throw new RuntimeException('Delete cleanup pending');
    cloud_reply(200, ['deleted'=>true]);
}
