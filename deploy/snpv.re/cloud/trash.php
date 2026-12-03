<?php
// Snapvere by Brendigo
declare(strict_types=1);

// All callers hold the existing exclusive account lock. The .trash marker
// is a visibility boundary, not a second copy: bytes remain quota-accounted.
function cloud_trash_meta(string $directory,string $id): array {
    if (!cloud_id($id)) cloud_reply(404,['error'=>'Unavailable']);
    $marker=$directory.'/'.$id.'.trash';
    if (!is_file($marker)||is_link($marker)) cloud_reply(404,['error'=>'Unavailable']);
    foreach (['.json','.deleted','.meta','.part'] as $suffix) {
        $path=$directory.'/'.$id.$suffix;
        if (file_exists($path)||is_link($path)) throw new RuntimeException('Ambiguous trash state');
    }
    $record=cloud_json_file($marker);
    $blob=$directory.'/'.$id.'.blob';
    if (($record['id'] ?? '')!==$id || !cloud_sync_name($record['name'] ?? null)
        || !is_int($record['size'] ?? null) || $record['size']<1 || $record['size']>CLOUD_MAX_FILE
        || !is_string($record['sha256'] ?? null) || !preg_match('/\A[0-9a-f]{64}\z/D',$record['sha256'])
        || is_link($blob)||!is_file($blob)||filesize($blob)!==$record['size'])
        throw new RuntimeException('Invalid trash record');
    return $record;
}
function cloud_trash_records(string $directory): array {
    $items=[];
    foreach (new DirectoryIterator($directory) as $entry) {
        if (!preg_match('/\A([0-9a-f]{32})\.trash\z/D',$entry->getFilename(),$match)) continue;
        if (count($items)>=CLOUD_MAX_FILES) throw new RuntimeException('Trash item limit');
        $items[]=cloud_trash_meta($directory,$match[1]);
    }
    usort($items,fn(array $a,array $b)=>($b['created'] ?? 0)<=>($a['created'] ?? 0));
    return $items;
}
function cloud_trash_move(string $root,array $auth,string $id): never {
    $dir=$auth['directory'];
    cloud_meta($dir,$id);
    foreach (['.trash','.deleted','.meta','.part'] as $suffix) {
        $path=$dir.'/'.$id.$suffix;
        if (file_exists($path)||is_link($path)) cloud_reply(409,['error'=>'Storage recovery required']);
    }
    cloud_link_remove($root,$auth,$id);
    if (!rename($dir.'/'.$id.'.json',$dir.'/'.$id.'.trash'))
        throw new RuntimeException('Trash publication failed');
    cloud_reply(200,['trashed'=>true]);
}
function cloud_trash_restore(string $directory,string $id): never {
    $record=cloud_trash_meta($directory,$id);
    $digest=hash_file('sha256',$directory.'/'.$id.'.blob');
    if (!is_string($digest)||!hash_equals($record['sha256'],$digest))
        cloud_reply(409,['error'=>'Stored media integrity check failed']);
    if (!rename($directory.'/'.$id.'.trash',$directory.'/'.$id.'.json'))
        throw new RuntimeException('Restore publication failed');
    cloud_reply(200,['restored'=>true]);
}
// Export only account-owned metadata, never token hashes, recovery secrets,
// password hashes, device credentials or operator-only information.
function cloud_account_export(array $auth,array $access): never {
    $directory=$auth['directory'];
    $files=[];
    foreach (new DirectoryIterator($directory) as $entry) {
        if (!preg_match('/\A([0-9a-f]{32})\.json\z/D',$entry->getFilename(),$match)) continue;
        if (count($files)>=CLOUD_MAX_FILES) throw new RuntimeException('Account item limit');
        $files[]=cloud_meta($directory,$match[1]);
    }
    $safe=fn(array $item)=>array_intersect_key($item,array_flip(['id','name','size','sha256','mime','created']));
    $sessions=[];
    foreach (cloud_sessions($access) as $item)
        $sessions[]=array_intersect_key($item,array_flip(['id','created','expires']));
    cloud_reply(200,[
        'schema'=>1,'exportedAt'=>time(),'account'=>$auth['account'],
        'email'=>$access['identity']['email'] ?? null,'quota'=>$access['quota'],
        'expires'=>$access['expires'],'uploadAllowed'=>cloud_upload_allowed($access),
        'files'=>array_map($safe,$files),'trash'=>array_map($safe,cloud_trash_records($directory)),
        'sessions'=>$sessions,'billingSummary'=>cloud_billing_summary($access),
    ]);
}
