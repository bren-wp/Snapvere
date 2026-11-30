<?php
// Snapvere by Brendigo
declare(strict_types=1);
const MAX_DIRECT_SHARE=16777216;
const MAX_SHARE=67108864;
const QUOTA=2147483648;
function milliseconds(): int { return (int)floor(microtime(true)*1000); }
function b64u(string $v): string { return rtrim(strtr(base64_encode($v),'+/','-_'),'='); }
function share_types(): array { return ['image/png'=>'png','image/jpeg'=>'jpg','image/gif'=>'gif','image/webp'=>'webp','video/mp4'=>'mp4']; }
function share_origin(): bool { return in_array($_SERVER['HTTP_ORIGIN']??'', ['http://tauri.localhost','https://tauri.localhost','tauri://localhost'],true); }
function share_headers(): void {
    header('Cache-Control: no-store'); header('Referrer-Policy: no-referrer'); header('X-Robots-Tag: noindex, nofollow, noarchive');
    header('X-Content-Type-Options: nosniff'); header('X-Frame-Options: DENY'); header('Strict-Transport-Security: max-age=31536000');
    header("Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; media-src 'self'; connect-src 'self'; font-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
    if (share_origin()) { header('Access-Control-Allow-Origin: '.$_SERVER['HTTP_ORIGIN']); header('Vary: Origin'); }
}
function share_json(int $status,array $body): never { http_response_code($status); header('Content-Type: application/json'); echo json_encode($body,JSON_THROW_ON_ERROR); exit; }
function fail_share(int $status): never { share_json($status,['error'=>'Request unavailable']); }
function storage_path(): string {
    $explicit=getenv('SNAPVERE_SHARE_STORAGE');
    if (is_string($explicit)&&$explicit!=='') return $explicit;
    // A subdomain may live beneath public_html: never assume its parent is private.
    $home=getenv('HOME');
    if (function_exists('posix_geteuid')&&function_exists('posix_getpwuid')) {
        $account=posix_getpwuid(posix_geteuid());
        if (is_array($account)&&is_string($account['dir']??null)) $home=$account['dir'];
    }
    $home=is_string($home)?realpath($home):false;
    $web=realpath(__DIR__);
    if (!$home||!$web||$home==='/'||!str_starts_with($web,$home.DIRECTORY_SEPARATOR)) throw new RuntimeException('Private home directory unavailable');
    return $home.'/.snapvere-share-data-'.substr(hash('sha256',__DIR__),0,16);
}
function initialize_storage(): array {
    $path=storage_path();
    if (!is_dir($path)&&!@mkdir($path,0700)&&!is_dir($path)) throw new RuntimeException();
    $root=share_storage();
    $lock=fopen($root.'/lock','c');
    if (!$lock||!flock($lock,LOCK_EX)) throw new RuntimeException();
    try {
        $keyPath=$root.'/key';
        if (!file_exists($keyPath)&&!is_link($keyPath)) {
            // An existing store without its original key must not be silently re-keyed.
            foreach (scandir($root)?:[] as $entry) if (!in_array($entry,['.','..','lock'],true)) throw new RuntimeException();
            write_new($keyPath,bin2hex(random_bytes(32)));
        }
        return [$root,share_key($root)];
    } finally { flock($lock,LOCK_UN); fclose($lock); }
}
// Anonymous, short-lived one-use grant issuance. Origin is a browser boundary,
// not identity. Limit by connection address and a global hourly budget.
function issue_grant(string $root,string $key): string {
    $address=$_SERVER['REMOTE_ADDR']??'';
    if (!filter_var($address,FILTER_VALIDATE_IP)) fail_share(400);
    $bucket=(int)floor(milliseconds()/3600000);
    $id=hash_hmac('sha256','rate:'.$bucket.':'.$address,$key);
    $lock=fopen($root.'/lock','c');
    if (!$lock||!flock($lock,LOCK_EX|LOCK_NB)) fail_share(503);
    try {
        $p=$root.'/rate.json';
        $rate=['hour'=>$bucket,'total'=>0,'clients'=>[]];
        if (file_exists($p)||is_link($p)) {
            if (is_link($p)||!is_file($p)||filesize($p)>16384) throw new RuntimeException();
            $old=json_decode((string)file_get_contents($p),true,8,JSON_THROW_ON_ERROR);
            if (!is_array($old)||!is_int($old['hour']??null)||!is_int($old['total']??null)||!is_array($old['clients']??null)||$old['hour']>$bucket) throw new RuntimeException();
            if ($old['hour']===$bucket) $rate=$old;
        }
        if ($rate['total']>=60||($rate['clients'][$id]??0)>=4) { header('Retry-After: 3600'); fail_share(429); }
        // The exclusive upload lock also serializes bounded retention cleanup.
        maintain_expired($root,milliseconds());
        if (storage_bytes($root)+4096>QUOTA || disk_free_space($root)<67108864) fail_share(507);
        $rate['total']++; $rate['clients'][$id]=($rate['clients'][$id]??0)+1;
        $tmp=$root.'/rate-'.bin2hex(random_bytes(12)).'.tmp';
        write_new($tmp,json_encode($rate,JSON_THROW_ON_ERROR));
        if (!rename($tmp,$p)) throw new RuntimeException();
        $payload=(milliseconds()+3600000).'.'.b64u(random_bytes(24));
        return $payload.'.'.b64u(hash_hmac('sha256',$payload,$key,true));
    } finally { flock($lock,LOCK_UN); fclose($lock); }
}
function share_storage(): string {
    $path=storage_path(); $root=realpath($path); $web=realpath(__DIR__);
    if (!$root||!$web||is_link($path)||!is_dir($root)||$root===$web||str_starts_with($root,$web.DIRECTORY_SEPARATOR)||str_starts_with($web,$root.DIRECTORY_SEPARATOR)||(fileperms($root)&0077)!==0) throw new RuntimeException('Private storage unavailable');
    return $root;
}
function share_key(string $root): string {
    $p=$root.'/key'; if (is_link($p)||!is_file($p)||(fileperms($p)&0077)!==0) throw new RuntimeException();
    $key=file_get_contents($p,false,null,0,65); if (!is_string($key)||!preg_match('/\A[0-9a-f]{64}\z/',$key)) throw new RuntimeException(); return $key;
}
function share_bearer(): string { $a=$_SERVER['HTTP_AUTHORIZATION']??$_SERVER['REDIRECT_HTTP_AUTHORIZATION']??''; return str_starts_with($a,'Bearer ')?substr($a,7):''; }
function grant_ok(string $key,string $grant): bool {
    if (!preg_match('/\A([0-9]{13})\.([A-Za-z0-9_-]{32})\.([A-Za-z0-9_-]{43})\z/',$grant,$m)) return false;
    $now=milliseconds(); return (int)$m[1]>$now&&(int)$m[1]<=$now+86400000&&hash_equals(b64u(hash_hmac('sha256',$m[1].'.'.$m[2],$key,true)),$m[3]);
}
function capabilities(string $key,string $grant): array {
    return array_map(fn($purpose)=>b64u(hash_hmac('sha256','snapvere-share-v1:'.$purpose.':'.$grant,$key,true)),['view','revoke']);
}
function write_new(string $path,string $value): void {
    $fp=fopen($path,'xb'); if (!$fp) throw new RuntimeException();
    try { if (!chmod($path,0600)||fwrite($fp,$value)!==strlen($value)||!fflush($fp)||!fsync($fp)) throw new RuntimeException(); } finally { fclose($fp); }
}
function media_metadata_mac(string $key,string $id,array $m): string {
    return hash_hmac('sha256','snapvere-media-metadata-v2:'.json_encode([$id,$m['type'],$m['size'],$m['expiresAt'],$m['sha256'],$m['grant'],$m['revoke']],JSON_UNESCAPED_SLASHES|JSON_THROW_ON_ERROR),$key);
}
function sign_media_metadata(string $key,string $id,array $m): array {
    $m['version']=2;$m['mac']=media_metadata_mac($key,$id,$m);return $m;
}
function verify_media_metadata(string $key,string $id,array $m): bool {
    foreach (['type','size','expiresAt','sha256','grant','revoke'] as $field) if (!array_key_exists($field,$m)) return false;
    if (!array_key_exists('version',$m)&&!array_key_exists('mac',$m)) return count($m)===6;
    return ($m['version']??null)===2&&count($m)===8&&is_string($m['mac']??null)&&preg_match('/\A[0-9a-f]{64}\z/',$m['mac'])&&hash_equals(media_metadata_mac($key,$id,$m),$m['mac']);
}
function metadata(string $dir,string $key): ?array {
    if (is_link($dir)||!is_dir($dir)) return null;
    $p=$dir.'/meta.json'; $media=$dir.'/media';
    if (is_link($p)||is_link($media)||!is_file($p)||!is_file($media)||filesize($p)>4096) return null;
    $pi=lstat($p); $mi=lstat($media);
    if (!$pi||!$mi||$pi['nlink']!==1||$mi['nlink']!==1) return null;
    $fp=@fopen($p,'rb');if (!$fp) return null;
    try {
        $before=fstat($fp);
        if (!$before||($before['mode']&0170000)!==0100000||$before['nlink']!==1||$before['dev']!==$pi['dev']||$before['ino']!==$pi['ino']||$before['size']!==$pi['size']||$before['size']<1||$before['size']>4096) return null;
        $raw=stream_get_contents($fp,4097);$after=fstat($fp);
        if (!is_string($raw)||strlen($raw)!==$before['size']||!$after||$after['size']!==$before['size']||$after['nlink']!==1||$after['mtime']!==$before['mtime']||$after['ctime']!==$before['ctime']) return null;
        $m=json_decode($raw,true,8);
    } finally {fclose($fp);}
    if (!is_array($m)||!is_string($m['type']??null)||!isset(share_types()[$m['type']])||!is_int($m['size']??null)||$m['size']<1||$m['size']>MAX_SHARE||filesize($media)!==$m['size']||!is_int($m['expiresAt']??null)) return null;
    foreach (['sha256','grant','revoke'] as $k) if (!is_string($m[$k]??null)||!preg_match('/\A[0-9a-f]{64}\z/',$m[$k])) return null;
    return verify_media_metadata($key,basename($dir),$m)?$m:null;
}
function storage_bytes(string $root): int {
    $bytes=0; $count=0;
    $it=new RecursiveIteratorIterator(new RecursiveDirectoryIterator($root,FilesystemIterator::SKIP_DOTS),RecursiveIteratorIterator::SELF_FIRST);
    foreach ($it as $entry) { if (++$count>100000||$it->getDepth()>3||$entry->isLink()) throw new RuntimeException(); if ($entry->isFile()) { $info=lstat($entry->getPathname()); if (!$info||$info['nlink']!==1) throw new RuntimeException(); $bytes+=$info['size']; } elseif (!$entry->isDir()) throw new RuntimeException(); }
    return $bytes;
}
// Called only under the exclusive storage lock. Never recursively delete an
// unrecognized directory or remove an unexpired or malformed share. A reader
// with an already-open handle may finish after expiry or revocation.
function maintain_expired(string $root,int $now): int {
    $removed=0; $scanned=0;
    $entries=new FilesystemIterator($root,FilesystemIterator::SKIP_DOTS);
    foreach ($entries as $entry) {
        if (++$scanned>100000 || $removed>=16) break;
        $name=$entry->getFilename(); $path=$entry->getPathname();
        if ($entry->isLink()) continue;
        if ($entry->isDir() && preg_match('/\A[0-9a-f]{64}\z/',$name)) {
            $m=metadata($path,share_key($root));
            if (!$m || $m['expiresAt']<1 || $m['expiresAt']>$now) continue;
            $names=scandir($path);
            if ($names!==['.','..','media','meta.json']) continue;
            $retired=$root.'/retired-'.bin2hex(random_bytes(16));
            if (file_exists($retired)||is_link($retired)) continue;
            if (!rename($path,$retired)) continue;
            remove_pending($retired);
            $removed++;
        } elseif ($entry->isFile() && preg_match('/\Ashort-([0-9a-f]{64})\z/',$name,$short)) {
            $record=short_record_by_hash($root,share_key($root),$short[1]);
            if ($record && $record['expiresAt']<=$now && unlink($path)) $removed++;
        } elseif ($entry->isFile() && preg_match('/\Aused-[0-9a-f]{64}\z/',$name)) {
            $info=lstat($path);
            if (!$info||$info['nlink']!==1||!in_array($info['size'],[13,19],true)) continue;
            $value=file_get_contents($path,false,null,0,20);
            // Legacy markers store consumption time. The verifier accepts a
            // maximum 24-hour future expiry, so keep markers for 25 hours.
            if (!is_string($value)||!preg_match('/\A(?:abort:)?([0-9]{13})\z/',$value,$stamp)||(int)$stamp[1]<1||(int)$stamp[1]>$now-90000000) continue;
            if (unlink($path)) $removed++;
        }
    }
    return $removed;
}
function remove_pending(string $dir): void {
    if (is_link($dir)||!is_dir($dir)) return;
    foreach (scandir($dir)?:[] as $name) if (!in_array($name,['.','..','media','meta.json'],true)) return;
    foreach (['media','meta.json'] as $name) {
        $p=$dir.'/'.$name;
        if (is_link($p)) return;
        if (file_exists($p)) {
            $info=lstat($p);
            if (!$info||($info['mode']&0170000)!==0100000||$info['nlink']!==1) return;
        }
    }
    foreach (['media','meta.json'] as $name) { $p=$dir.'/'.$name; if (is_file($p)) unlink($p); }
    rmdir($dir);
}
function valid_media_signature(string $type,string $head,string $tail,int $n): bool {
    return match($type) { 'image/png'=>str_starts_with($head,"\x89PNG\r\n\x1a\n"),'image/jpeg'=>str_starts_with($head,"\xff\xd8\xff")&&$tail==="\xff\xd9",'image/gif'=>in_array(substr($head,0,6),['GIF87a','GIF89a'],true),'image/webp'=>substr($head,0,4)==='RIFF'&&substr($head,8,4)==='WEBP','video/mp4'=>$n>=12&&substr($head,4,4)==='ftyp',default=>false };
}
function stage_media(string $path,int $size,string $type): ?string {
    $in=fopen('php://input','rb'); $out=fopen($path,'xb'); if (!$in||!$out) throw new RuntimeException();
    $n=0; $head=''; $tail=''; $hash=hash_init('sha256');
    try {
        if (!chmod($path,0600)) throw new RuntimeException();
        while (!feof($in)) { $chunk=fread($in,65536); if ($chunk===false) throw new RuntimeException(); if ($chunk==='') break; $n+=strlen($chunk); if ($n>$size) return null; $head=substr($head.$chunk,0,16); $tail=substr($tail.$chunk,-2); hash_update($hash,$chunk); if (fwrite($out,$chunk)!==strlen($chunk)) throw new RuntimeException(); }
        $valid=valid_media_signature($type,$head,$tail,$n);
        if ($n!==$size||!$valid) return null;
        if (!fflush($out)||!fsync($out)) throw new RuntimeException(); return hash_final($hash);
    } finally { fclose($in); fclose($out); }
}
function serve_media(string $dir,array $m,bool $download=false): never {
    $p=$dir.'/media'; $before=lstat($p); $fp=fopen($p,'rb'); if (!$before||!$fp||is_link($p)) fail_share(404);
    $info=fstat($fp); if (!$info||($info['mode']&0170000)!==0100000||$info['nlink']!==1||$info['ino']!==$before['ino']||$info['dev']!==$before['dev']||$info['size']!==$m['size']) fail_share(404);
    $size=$m['size']; $start=0; $end=$size-1; $range=$_SERVER['HTTP_RANGE']??'';
    if ($range!=='') {
        if (!preg_match('/\Abytes=([0-9]{0,9})-([0-9]{0,9})\z/',$range,$r)||($r[1]===''&&$r[2]==='')) { header('Content-Range: bytes */'.$size); fail_share(416); }
        $start=$r[1]===''?max(0,$size-(int)$r[2]):(int)$r[1]; $end=$r[1]!==''&&$r[2]!==''?min($end,(int)$r[2]):$end;
        if ($start>$end||$start>=$size) { header('Content-Range: bytes */'.$size); fail_share(416); }
    }
    // Hash the full opened file, collecting only the requested byte range.
    // Send no media headers or body until those exact bytes are verified.
    $selected=tmpfile();
    if (!$selected) { fclose($fp); fail_share(503); }
    $hash=hash_init('sha256'); $written=0; $pos=0;
    while ($pos<$size) {
        $b=fread($fp,min(65536,$size-$pos));
        if ($b===false||$b==='') { fclose($fp); fail_share(404); }
        $count=strlen($b); hash_update($hash,$b);
        $from=max($start,$pos); $to=min($end+1,$pos+$count);
        if ($from<$to) {
            $part=substr($b,$from-$pos,$to-$from);
            if (fwrite($selected,$part)!==strlen($part)) { fclose($fp); fclose($selected); fail_share(503); }
            $written+=strlen($part);
        }
        $pos+=$count;
    }
    $after=fstat($fp); fclose($fp);
    if (!$after||$after['size']!==$info['size']||$after['nlink']!==1||$after['mtime']!==$info['mtime']||$after['ctime']!==$info['ctime']||$written!==$end-$start+1||!hash_equals($m['sha256'],hash_final($hash))||$m['expiresAt']<=milliseconds()) fail_share(404);
    if (!fflush($selected)||!rewind($selected)) { fclose($selected); fail_share(503); }
    if ($range!=='') { http_response_code(206); header("Content-Range: bytes $start-$end/$size"); }
    header('Content-Type: '.$m['type']); header('Content-Length: '.$written); header('Accept-Ranges: bytes'); header('Content-Disposition: '.($download?'attachment':'inline').'; filename=Snapvere.'.share_types()[$m['type']]);
    while (!feof($selected)&&!connection_aborted()) {
        $part=fread($selected,65536);
        if ($part===false||$part==='') break;
        echo $part;
    }
    fclose($selected); exit;
}

/** Short links use a separate authenticated record namespace; no remote fetch. */
function short_destination(mixed $value): bool {
    if (!is_string($value)||strlen($value)>2048||!preg_match('/\A[\x21-\x7e]+\z/',$value)||strpbrk($value,"\\<>\"\x60")!==false) return false;
    if (!preg_match('~\Ahttps?://([A-Za-z0-9.-]+)(?:[/?#]|\z)~',$value,$m)) return false;
    $host=strtolower($m[1]); $parts=explode('.',$host); $tld=end($parts);
    if (strlen($host)>253||count($parts)<2||!preg_match('/\A[a-z]{2,63}\z/',$tld)||in_array($tld,['local','localhost','internal','test','invalid','example','onion'],true)) return false;
    foreach ($parts as $part) if (!preg_match('/\A[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\z/',$part)) return false;
    return true;
}
function short_mac(string $key,string $id,string $url,int $expires,string $revoke): string {
    return hash_hmac('sha256','snapvere-short-v1:'.$id.':'.json_encode([$url,$expires,$revoke],JSON_UNESCAPED_SLASHES|JSON_THROW_ON_ERROR),$key);
}
function short_record(string $root,string $key,string $token): ?array {
    return short_record_by_hash($root,$key,hash('sha256',$token));
}
function short_record_by_hash(string $root,string $key,string $id): ?array {
    if (!preg_match('/\A[0-9a-f]{64}\z/',$id)) return null;
    $path=$root.'/short-'.$id;
    if (is_link($path)||!is_file($path)) return null;
    $before=lstat($path); if (!$before||$before['nlink']!==1||$before['size']<1||$before['size']>4096) return null;
    $fp=fopen($path,'rb'); if (!$fp) return null;
    try {
        $info=fstat($fp); if (!$info||$info['dev']!==$before['dev']||$info['ino']!==$before['ino']||$info['nlink']!==1||$info['size']!==$before['size']) return null;
        $raw=stream_get_contents($fp,4097); $after=fstat($fp);
        if (!is_string($raw)||strlen($raw)!==$info['size']||!$after||$after['size']!==$info['size']||$after['mtime']!==$info['mtime']||$after['ctime']!==$info['ctime']||$after['nlink']!==1) return null;
    } finally { fclose($fp); }
    $m=json_decode($raw,true,8);
    if (!is_array($m)||!short_destination($m['url']??null)||!is_int($m['expiresAt']??null)||$m['expiresAt']<1) return null;
    foreach (['mac','revoke'] as $k) if (!is_string($m[$k]??null)||!preg_match('/\A[0-9a-f]{64}\z/',$m[$k])) return null;
    if (!hash_equals(short_mac($key,$id,$m['url'],$m['expiresAt'],$m['revoke']),$m['mac'])) return null;
    return $m;
}
function short_dispatch(string $method,string $token): never {
    if ($method==='POST'&&$token==='') {
        $size=$_SERVER['CONTENT_LENGTH']??'';
        if (($_SERVER['HTTP_ORIGIN']??'')!=='https://snpv.re'||($_SERVER['CONTENT_TYPE']??'')!=='application/json'||isset($_SERVER['HTTP_TRANSFER_ENCODING'])||!preg_match('/\A[0-9]{1,4}\z/',(string)$size)||(int)$size<1||(int)$size>4096) fail_share(400);
        $raw=file_get_contents('php://input',false,null,0,4097);
        if (!is_string($raw)||strlen($raw)!==(int)$size) fail_share(400);
        $data=json_decode($raw,true,8);
        if (!is_array($data)||array_diff(array_keys($data),['url','ttl'])||!short_destination($data['url']??null)) fail_share(400);
        $ttl=array_key_exists('ttl',$data)?$data['ttl']:86400;
        if (!in_array($ttl,[3600,86400,604800],true)) fail_share(400);
        [$root,$key]=initialize_storage();
        // Reuse the same durable anonymous issuance budget as media shares.
        issue_grant($root,$key);
        $lock=fopen($root.'/lock','c');
        if (!$lock||!flock($lock,LOCK_EX|LOCK_NB)) fail_share(503);
        try {
            if (storage_bytes($root)+8192>QUOTA||disk_free_space($root)<67117056) fail_share(507);
            $id=b64u(random_bytes(16)); $revocation=b64u(random_bytes(32));
            $expires=milliseconds()+$ttl*1000; $revoke=hash('sha256',$revocation);
            $record=['url'=>$data['url'],'expiresAt'=>$expires,'revoke'=>$revoke,'mac'=>short_mac($key,hash('sha256',$id),$data['url'],$expires,$revoke)];
            write_new($root.'/short-'.hash('sha256',$id),json_encode($record,JSON_UNESCAPED_SLASHES|JSON_THROW_ON_ERROR));
            share_json(201,['url'=>'https://snpv.re/l/'.$id,'expiresAt'=>$expires,'revocation'=>$revocation]);
        } finally { flock($lock,LOCK_UN); fclose($lock); }
    }
    if ($token==='') fail_share(404);
    $root=share_storage(); $key=share_key($root);
    $record=short_record($root,$key,$token);
    if (!$record) fail_share(404);
    if ($method==='GET'&&$record['expiresAt']>milliseconds()) share_json(200,['destination'=>$record['url'],'expiresAt'=>$record['expiresAt']]);
    if ($method==='DELETE') {
        $secret=share_bearer();
        if (!preg_match('/\A[A-Za-z0-9_-]{43}\z/',$secret)||!hash_equals($record['revoke'],hash('sha256',$secret))) fail_share(404);
        $lock=fopen($root.'/lock','c'); if (!$lock||!flock($lock,LOCK_EX|LOCK_NB)) fail_share(503);
        try {
            $record=short_record($root,$key,$token);
            if (!$record||!hash_equals($record['revoke'],hash('sha256',$secret))) fail_share(404);
            if (!unlink($root.'/short-'.hash('sha256',$token))) throw new RuntimeException();
            http_response_code(204); exit;
        } finally { flock($lock,LOCK_UN); fclose($lock); }
    }
    fail_share(404);
}
