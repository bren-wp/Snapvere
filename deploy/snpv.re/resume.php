<?php
// Snapvere by Brendigo
declare(strict_types=1);
// Loaded exclusively by the front controller. All writes are serialized by
// the private-store lock. One authenticated grant identifies one upload.
const RESUME_BLOCK=262144;

function resume_spec(): array {
    $type=$_SERVER['HTTP_X_SHARE_TYPE']??'';
    $size=$_SERVER['HTTP_X_SHARE_SIZE']??'';
    $ttl=$_SERVER['HTTP_X_SHARE_TTL']??'';
    $digest=$_SERVER['HTTP_X_SHARE_SHA256']??'';
    if (!isset(share_types()[$type]) || !preg_match('/\A[0-9]{1,8}\z/',$size) ||
        (int)$size<1 || (int)$size>MAX_SHARE ||
        !in_array($ttl,['3600','86400','604800'],true) ||
        !preg_match('/\A[0-9a-f]{64}\z/',$digest)) fail_share(400);
    return ['type'=>$type,'size'=>(int)$size,'ttl'=>(int)$ttl,'sha256'=>$digest];
}
function resume_read_file(string $path,int $limit,bool $synchronize=false): ?string {
    clearstatcache(true,$path);
    $i=@lstat($path);
    if (!$i || ($i['mode']&0170000)!==0100000 || $i['nlink']!==1 || $i['size']>$limit) return null;
    $fp=@fopen($path,'rb'); if (!$fp) return null;
    try {
        $j=fstat($fp);
        if (!$j || $i['dev']!==$j['dev'] || $i['ino']!==$j['ino'] || $i['size']!==$j['size']) return null;
        $data=stream_get_contents($fp,$limit+1);
        if ($synchronize&&!fsync($fp)) return null;
        $after=fstat($fp);
        return is_string($data)&&strlen($data)===$i['size']&&$after&&$after['size']===$j['size']&&$after['nlink']===1&&$after['mtime']===$j['mtime']&&$after['ctime']===$j['ctime']?$data:null;
    } finally { fclose($fp); }
}
function resume_manifest_mac(string $key,string $raw): string {
    return hash_hmac('sha256','snapvere-resume-php-v1:'.$raw,$key);
}
function resume_manifest(string $dir,string $key,bool $allowLegacy=false): ?array {
    if (is_link($dir)||!is_dir($dir)) return null;
    $raw=resume_read_file($dir.'/upload.json',2048);
    if ($raw===null) return null;
    $macPath=$dir.'/upload.mac';
    if (file_exists($macPath)||is_link($macPath)) {
        $mac=resume_read_file($macPath,64);
        if ($mac===null||!hash_equals(resume_manifest_mac($key,$raw),$mac)) return null;
    } elseif (!$allowLegacy) return null;
    $m=json_decode($raw,true,8);
    if (!is_array($m)||count($m)!==6||!is_string($m['type']??null)||!isset(share_types()[$m['type']])
        ||!is_int($m['size']??null)||$m['size']<1||$m['size']>MAX_SHARE
        ||!in_array($m['ttl']??null,[3600,86400,604800],true)
        ||!is_string($m['sha256']??null)||!preg_match('/\A[0-9a-f]{64}\z/',$m['sha256'])
        ||!is_string($m['grant']??null)||!preg_match('/\A[0-9a-f]{64}\z/',$m['grant'])
        ||!is_int($m['deadline']??null)||$m['deadline']<1) return null;
    return $m;
}
function resume_chunk_name(int $index): string {return sprintf('chunk-%04d',$index);}
function resume_staged_name(int $index): string {return 'staged-'.resume_chunk_name($index);}
function resume_offset(string $dir,array $m,bool $allowStaged=false): ?int {
    $names=scandir($dir); if ($names===false) return null;
    $offset=0; $index=0; $gap=false; $staged=[];
    foreach ($names as $name) {
        if (in_array($name,['.','..','upload.json','upload.mac'],true)) continue;
        if (str_starts_with($name,'staged-')) {$staged[]=$name;continue;}
        if ($name!==resume_chunk_name($index)||$gap||$offset>=$m['size']) return null;
        $expected=min(RESUME_BLOCK,$m['size']-$offset);
        // Offset is structural; duplicate chunks and finish verify content.
        clearstatcache(true,$dir.'/'.$name);
        $info=@lstat($dir.'/'.$name);
        if (!$info||($info['mode']&0170000)!==0100000||$info['nlink']!==1||$info['size']!==$expected) return null;
        $offset+=$expected; $index++;
    }
    if ($staged) {
        if (!$allowStaged||count($staged)!==1||$offset>=$m['size']||$staged[0]!==resume_staged_name($index)) return null;
        $path=$dir.'/'.$staged[0];clearstatcache(true,$path);$info=@lstat($path);
        if (!$info||($info['mode']&0170000)!==0100000||$info['nlink']!==1||$info['size']!==min(RESUME_BLOCK,$m['size']-$offset)) return null;
    }
    return $offset;
}
function resume_remove(string $dir,array $m): bool {
    if (resume_offset($dir,$m)===null) return false;
    foreach (scandir($dir)?:[] as $name) {
        if (preg_match('/\Achunk-[0-9]{4}\z/',$name) && !unlink($dir.'/'.$name)) return false;
    }
    return unlink($dir.'/upload.json') && unlink($dir.'/upload.mac') && rmdir($dir);
}
function resume_cleanup(string $root,string $key,int $now): int {
    $removed=0;$scanned=0;
    foreach (new FilesystemIterator($root,FilesystemIterator::SKIP_DOTS) as $entry) {
        if (++$scanned>100000||$removed>=8) break;
        $name=$entry->getFilename();
        if ($entry->isLink()||!$entry->isDir()||!preg_match('/\Aresume-([0-9a-f]{64})\z/',$name,$match)) continue;
        $m=resume_manifest($entry->getPathname(),$key);
        if ($m&&$m['grant']===$match[1]&&$m['deadline']<=$now&&resume_remove($entry->getPathname(),$m)) $removed++;
    }
    return $removed;
}
// Prepared publication receipt is also the consumed-grant tombstone.
function publication_mac(string $key,int $deadline,string $destination,array $meta): string {
    return hash_hmac('sha256','snapvere-publication-php-v1:'.json_encode([$deadline,$destination,$meta],JSON_UNESCAPED_SLASHES|JSON_THROW_ON_ERROR),$key);
}
function publication_verify(string $pending,string $used,string $key,int $deadline,string $destination,string $grantHash,string $revocation): ?array {
    $raw=resume_read_file($used,4096);if ($raw===null) return null;
    $receipt=json_decode($raw,true,8);$meta=$receipt['meta']??null;
    if (!is_array($meta)||($receipt['deadline']??null)!==$deadline||($meta['grant']??null)!==$grantHash||($meta['revoke']??null)!==hash('sha256',$revocation)
        ||!is_string($meta['type']??null)||!isset(share_types()[$meta['type']])||!is_int($meta['size']??null)||$meta['size']<1||$meta['size']>MAX_SHARE
        ||!is_string($meta['sha256']??null)||!preg_match('/\A[0-9a-f]{64}\z/',$meta['sha256'])||!is_int($meta['expiresAt']??null)||$meta['expiresAt']<=milliseconds()||$meta['expiresAt']>$deadline+604800000
        ||!verify_media_metadata($key,$destination,$meta)||!is_string($receipt['mac']??null)||!hash_equals(publication_mac($key,$deadline,$destination,$meta),$receipt['mac'])) return null;
    if (is_link($pending)||!is_dir($pending)||scandir($pending)!==['.','..','media','meta.json']) return null;
    if (resume_read_file($pending.'/meta.json',4096)!==json_encode($meta,JSON_THROW_ON_ERROR)) return null;
    $path=$pending.'/media';clearstatcache(true,$path);$before=@lstat($path);
    if (!$before||($before['mode']&0170000)!==0100000||$before['nlink']!==1||$before['size']!==$meta['size']) return null;
    $fp=@fopen($path,'rb');if (!$fp) return null;
    try {
        $info=fstat($fp);
        if (!$info||$info['dev']!==$before['dev']||$info['ino']!==$before['ino']||$info['nlink']!==1||$info['size']!==$meta['size']) return null;
        $digest=hash_init('sha256');$pos=0;
        while ($pos<$meta['size']) {
            $bytes=fread($fp,min(65536,$meta['size']-$pos));
            if ($bytes===false||$bytes==='') return null;
            hash_update($digest,$bytes);$pos+=strlen($bytes);
        }
        if (!fsync($fp)) return null;
        $after=fstat($fp);
        if (!$after||$after['size']!==$info['size']||$after['nlink']!==1||$after['mtime']!==$info['mtime']||$after['ctime']!==$info['ctime']||!hash_equals($meta['sha256'],hash_final($digest))) return null;
        return $meta;
    } finally {fclose($fp);}
}
function resume_empty_body(): bool {
    return (int)($_SERVER['CONTENT_LENGTH']??0)===0&&!isset($_SERVER['HTTP_TRANSFER_ENCODING']);
}
function resume_dispatch(string $action,string $method): never {
    if ($method==='OPTIONS') {
        if (!share_origin()||($_SERVER['HTTP_ACCESS_CONTROL_REQUEST_METHOD']??'')!=='POST') fail_share(404);
        header('Access-Control-Allow-Methods: POST');
        header('Access-Control-Allow-Headers: authorization, content-type, x-share-type, x-share-size, x-share-sha256, x-share-ttl, x-share-offset');
        http_response_code(204);exit;
    }
    if ($method!=='POST') fail_share(405);
    $root=share_storage();$key=share_key($root);$grant=share_bearer();
    if (!grant_ok($key,$grant)) fail_share(401);
    if ($action!=='chunk'&&!resume_empty_body()) fail_share(400);
    $hash=hash('sha256',$grant);
    $dir=$root.'/resume-'.$hash;$used=$root.'/used-'.$hash;
    [$token,$revocation]=capabilities($key,$grant);
    $destination=hash('sha256',$token);$published=$root.'/'.$destination;
    $prepared=$root.'/publication-'.$hash;$deadline=(int)substr($grant,0,13);
    $lock=fopen($root.'/lock','c');
    if (!$lock||!flock($lock,LOCK_EX|LOCK_NB)) fail_share(503);
    try {
        if (!grant_ok($key,$grant)) fail_share(401);
        if (file_exists($published)||is_link($published)) fail_share(409);
        if ($action==='abort') {
            // Reserve the grant even when begin never reached the server.
            // A distinct tombstone makes lost abort acknowledgements retryable
            // without treating previously published/revoked shares as aborted.
            $marker=resume_read_file($used,19);
            if (file_exists($used)||is_link($used)) {
                if ($marker===null||!preg_match('/\Aabort:[0-9]{13}\z/',$marker)) fail_share(409);
            }
            $exists=file_exists($dir)||is_link($dir);
            $m=$exists?resume_manifest($dir,$key):null;
            if ($exists&&(!$m||$m['grant']!==$hash||$m['deadline']!==(int)substr($grant,0,13)||resume_offset($dir,$m)===null)) fail_share(409);
            if ($marker===null) write_new($used,'abort:'.milliseconds());
            if ($exists&&!resume_remove($dir,$m)) fail_share(503);
            http_response_code(204);exit;
        }
        if (file_exists($used)||is_link($used)) {
            if (!in_array($action,['begin','status','finish'],true)||!is_dir($prepared)||is_link($prepared)) fail_share(409);
            $meta=publication_verify($prepared,$used,$key,$deadline,$destination,$hash,$revocation);
            if (!$meta) fail_share(409);
            if ($action==='begin') {
                $spec=resume_spec();$original=resume_manifest($dir,$key);
                if (!$original||$original['grant']!==$hash||$original['deadline']!==$deadline) fail_share(409);
                foreach ($spec as $k=>$v) if ($original[$k]!==$v||($k!=='ttl'&&$meta[$k]!==$v)) fail_share(409);
            }
            if ($action!=='finish') share_json(200,['offset'=>$meta['size'],'size'=>$meta['size'],'blockSize'=>RESUME_BLOCK]);
            if (!grant_ok($key,$grant)||$meta['expiresAt']<=milliseconds()) fail_share(409);
            clearstatcache(true,$published);
            if (file_exists($published)||is_link($published)||!rename($prepared,$published)) fail_share(409);
            $original=resume_manifest($dir,$key);
            if ($original&&$original['grant']===$hash&&$original['deadline']===$deadline) resume_remove($dir,$original);
            share_json(201,['url'=>'https://snpv.re/'.$token,'expiresAt'=>$meta['expiresAt'],'revocation'=>$revocation]);
        }
        if ($action==='begin') {
            $spec=resume_spec();
            // An older unfinished upload can be authenticated only after the
            // original grant holder explicitly re-confirms the identical spec.
            // Keep the original manifest and chunks; never adopt a bad MAC.
            $existing=resume_manifest($dir,$key,true);
            if ($existing!==null) {
                foreach ($spec as $k=>$v) if ($existing[$k]!==$v) fail_share(409);
                if ($existing['grant']!==$hash||$existing['deadline']!==(int)substr($grant,0,13)||resume_offset($dir,$existing,true)===null) fail_share(409);
                $macPath=$dir.'/upload.mac';
                if (!file_exists($macPath)&&!is_link($macPath)) {
                    $raw=resume_read_file($dir.'/upload.json',2048);
                    if ($raw===null||json_decode($raw,true,8)!==$existing) fail_share(409);
                    write_new($macPath,resume_manifest_mac($key,$raw));
                }
            } else {
                if (file_exists($dir)||is_link($dir)) fail_share(409);
                maintain_expired($root,milliseconds());
                resume_cleanup($root,$key,milliseconds());
                if (storage_bytes($root)+$spec['size']+4096>QUOTA || disk_free_space($root)<$spec['size']+67108864) fail_share(507);
                if (!mkdir($dir,0700)) throw new RuntimeException();
                $raw=json_encode($spec+['grant'=>$hash,'deadline'=>(int)substr($grant,0,13)],JSON_THROW_ON_ERROR);
                write_new($dir.'/upload.json',$raw);
                write_new($dir.'/upload.mac',resume_manifest_mac($key,$raw));
            }
        }
        $m=resume_manifest($dir,$key);
        if (!$m||$m['grant']!==$hash||$m['deadline']!==(int)substr($grant,0,13)) fail_share(404);
        $offset=resume_offset($dir,$m,in_array($action,['begin','status','chunk'],true));
        if ($offset===null) fail_share(409);
        if ($action==='begin'||$action==='status') share_json(200,['offset'=>$offset,'size'=>$m['size'],'blockSize'=>RESUME_BLOCK]);
        if ($action==='chunk') {
            $rawOffset=$_SERVER['HTTP_X_SHARE_OFFSET']??'';
            $rawLength=$_SERVER['CONTENT_LENGTH']??'';
            if (isset($_SERVER['HTTP_TRANSFER_ENCODING'])||($_SERVER['CONTENT_TYPE']??'')!=='application/octet-stream'||
                !preg_match('/\A[0-9]{1,8}\z/',$rawOffset)||!preg_match('/\A[0-9]{1,6}\z/',$rawLength)) fail_share(400);
            $start=(int)$rawOffset;$length=(int)$rawLength;
            if ($start%RESUME_BLOCK!==0||$start>$offset||$start>=$m['size']||$length!==min(RESUME_BLOCK,$m['size']-$start)) fail_share(409);
            $bytes=file_get_contents('php://input',false,null,0,$length+1);
            if (!is_string($bytes)||strlen($bytes)!==$length) fail_share(400);
            $name=$dir.'/'.resume_chunk_name(intdiv($start,RESUME_BLOCK));
            if ($start<$offset) {
                $saved=resume_read_file($name,$length);
                if ($saved===null||!hash_equals($saved,$bytes)) fail_share(409);
                share_json(200,['offset'=>$offset,'size'=>$m['size'],'blockSize'=>RESUME_BLOCK]);
            }
            $tmp=$dir.'/'.resume_staged_name(intdiv($start,RESUME_BLOCK));
            if (file_exists($tmp)||is_link($tmp)) {
                $saved=resume_read_file($tmp,$length,true);
                if ($saved===null||strlen($saved)!==$length||!hash_equals($saved,$bytes)) fail_share(409);
            } else {
                if (storage_bytes($root)+$length>QUOTA||disk_free_space($root)<$length+67108864) fail_share(507);
                write_new($tmp,$bytes);
            }
            if (!grant_ok($key,$grant)) fail_share(401);
            clearstatcache(true,$name);
            if (file_exists($name)||is_link($name)||!rename($tmp,$name)) fail_share(409);
            share_json(200,['offset'=>$offset+$length,'size'=>$m['size'],'blockSize'=>RESUME_BLOCK]);
        }
        if ($action!=='finish'||$offset!==$m['size']) fail_share(409);
        if (storage_bytes($root)+$m['size']+4096>QUOTA||disk_free_space($root)<$m['size']+67108864) fail_share(507);
        if (file_exists($prepared)||is_link($prepared)) fail_share(409);
        $pending=$prepared;
        if (!mkdir($pending,0700)) throw new RuntimeException();
        try {
            $fp=fopen($pending.'/media','xb');if (!$fp) throw new RuntimeException();
            $digest=hash_init('sha256');$head='';$tail='';
            try {
                for ($i=0,$n=0;$n<$m['size'];$i++) {
                    $count=min(RESUME_BLOCK,$m['size']-$n);
                    $bytes=resume_read_file($dir.'/'.resume_chunk_name($i),$count);
                    if ($bytes===null||strlen($bytes)!==$count||fwrite($fp,$bytes)!==$count) throw new RuntimeException();
                    $head=substr($head.$bytes,0,16);$tail=substr($tail.$bytes,-2);hash_update($digest,$bytes);$n+=$count;
                }
                if (!fflush($fp)||!fsync($fp)) throw new RuntimeException();
            } finally {fclose($fp);}
            $actual=hash_final($digest);
            if (!hash_equals($m['sha256'],$actual)||!valid_media_signature($m['type'],$head,$tail,$m['size'])) {
                remove_pending($pending);fail_share(415);
            }
            if (!grant_ok($key,$grant)) {remove_pending($pending);fail_share(401);}
            $expiry=milliseconds()+$m['ttl']*1000;
            $meta=sign_media_metadata($key,$destination,['type'=>$m['type'],'size'=>$m['size'],'expiresAt'=>$expiry,'sha256'=>$actual,'grant'=>$hash,'revoke'=>hash('sha256',$revocation)]);
            write_new($pending.'/meta.json',json_encode($meta,JSON_THROW_ON_ERROR));
            write_new($used,json_encode(['deadline'=>$deadline,'meta'=>$meta,'mac'=>publication_mac($key,$deadline,$destination,$meta)],JSON_THROW_ON_ERROR));
            if (!publication_verify($pending,$used,$key,$deadline,$destination,$hash,$revocation)||!grant_ok($key,$grant)) fail_share(409);
            clearstatcache(true,$published);
            if (file_exists($published)||is_link($published)||!rename($pending,$published)) throw new RuntimeException();
            $pending=null;
            // Publication is already committed; recover endpoint remains
            // authoritative if cleanup or the response is interrupted.
            resume_remove($dir,$m);
            share_json(201,['url'=>'https://snpv.re/'.$token,'expiresAt'=>$expiry,'revocation'=>$revocation]);
        } finally {if ($pending!==null&&!file_exists($used)&&!is_link($used)) remove_pending($pending);}
    } finally {flock($lock,LOCK_UN);fclose($lock);}
}
