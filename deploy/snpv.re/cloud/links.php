<?php
// Snapvere by Brendigo
declare(strict_types=1);

// One active capability per stored original. The private root lookup is
// insufficient by itself: authorization also requires the current account
// record and exact media digest, checked under the existing account lock.
function cloud_link_record(string $directory,string $id): ?array {
    if (!cloud_id($id)) cloud_reply(404,['error'=>'Unavailable']);
    $path=$directory.'/share-'.$id.'.json';
    if (!file_exists($path) && !is_link($path)) return null;
    $record=cloud_json_file($path);
    if (!is_string($record['hash'] ?? null) || !preg_match('/\A[0-9a-f]{64}\z/D',$record['hash'])
        || !is_string($record['sha256'] ?? null) || !preg_match('/\A[0-9a-f]{64}\z/D',$record['sha256'])
        || !is_int($record['expires'] ?? null) || $record['expires']<1)
        throw new RuntimeException('Invalid link record');
    return $record;
}
function cloud_link_create(string $root,array $auth,array $access,string $id): never {
    if (!isset($access['hash']) || !cloud_upload_allowed($access)) cloud_reply(403,['error'=>'Storage entitlement inactive']);
    $dir=$auth['directory'];
    $media=cloud_meta($dir,$id);
    $prior=cloud_link_record($dir,$id);
    $key=bin2hex(random_bytes(32));
    $hash=hash('sha256',$key);
    $expires=time()+86400;
    if ($access['expires']!==0) $expires=min($expires,$access['expires']);
    $lookup=$root.'/share-'.$hash.'.json';
    cloud_write_json($lookup,['account'=>$auth['account'],'id'=>$id]);
    $temp=$dir.'/share-stage-'.bin2hex(random_bytes(16)).'.tmp';
    cloud_write_json($temp,['hash'=>$hash,'sha256'=>$media['sha256'],'expires'=>$expires]);
    $path=$dir.'/share-'.$id.'.json';
    if (is_link($path) || !rename($temp,$path)) throw new RuntimeException('Link publication failed');
    // Older lookup cannot authorize after publication. Only remove the
    // old lookup whose content still binds it to this account and media.
    if ($prior!==null) cloud_link_cleanup($root,$prior['hash'],$auth['account'],$id);
    cloud_reply(201,['url'=>'https://snpv.re/cloud/shared.php#'.$key,'expires'=>$expires]);
}
function cloud_link_cleanup(string $root,string $hash,string $account,string $id): void {
    $path=$root.'/share-'.$hash.'.json';
    try {
        $lookup=cloud_json_file($path);
        if (($lookup['account'] ?? '')===$account && ($lookup['id'] ?? '')===$id) {
            if (!unlink($path)) error_log('Snapvere Cloud link lookup cleanup pending');
        }
    } catch (Throwable $error) {error_log('Snapvere Cloud link lookup cleanup pending');}
}
function cloud_link_remove(string $root,array $auth,string $id): void {
    $dir=$auth['directory'];
    $record=cloud_link_record($dir,$id);
    if ($record!==null) {
        if (!unlink($dir.'/share-'.$id.'.json')) throw new RuntimeException('Link revocation failed');
        cloud_link_cleanup($root,$record['hash'],$auth['account'],$id);
    }
}
function cloud_link_revoke(string $root,array $auth,string $id): never {
    cloud_link_remove($root,$auth,$id);
    cloud_reply(200,['revoked'=>true]);
}
function cloud_link_open(string $root,mixed $key,bool $preview): never {
    if (!is_string($key) || !preg_match('/\A[0-9a-f]{64}\z/D',$key)) cloud_reply(404,['error'=>'Link unavailable']);
    $hash=hash('sha256',$key);
    $path=$root.'/share-'.$hash.'.json';
    if (!is_file($path) || is_link($path)) cloud_reply(404,['error'=>'Link unavailable']);
    $lookup=cloud_json_file($path);
    $account=$lookup['account'] ?? '';
    $id=$lookup['id'] ?? '';
    if (!is_string($account) || !cloud_id($account) || !is_string($id) || !cloud_id($id))
        cloud_reply(404,['error'=>'Link unavailable']);
    $dir=$root.'/account-'.$account;
    if (is_link($dir) || !is_dir($dir) || (fileperms($dir)&0077)!==0) cloud_reply(404,['error'=>'Link unavailable']);
    $lock=cloud_lock($dir);
    $access=cloud_read_access($dir);
    $record=cloud_link_record($dir,$id);
    if ($access===null || $access['suspended'] || !cloud_upload_allowed($access)
        || $record===null || $record['expires']<time() || !hash_equals($record['hash'],$hash))
        cloud_reply(404,['error'=>'Link unavailable']);
    $meta=cloud_meta($dir,$id);
    if (!hash_equals($record['sha256'],$meta['sha256'])) cloud_reply(404,['error'=>'Link unavailable']);
    if ($preview && $meta['size']>64*1024*1024) cloud_reply(413,['error'=>'Use download for this media']);
    cloud_download($dir,$id,$preview);
}
