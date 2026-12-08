<?php
// Snapvere by Brendigo — private, opt-in Cloud launch waitlist.
declare(strict_types=1);
require_once __DIR__.'/gate-core.php';
const SV_WAITLIST_PLANS = ['personal'=>'Personal · 25 GB','plus'=>'Plus · 250 GB','studio'=>'Studio · 1 TB'];
const SV_WAITLIST_TTL = 365*86400;
function sv_waitlist_dir(): string {
    $dir=sv_private();
    foreach(['storage','data'] as $segment){
        $dir.='/'.$segment;
        if(is_link($dir)||(!is_dir($dir)&&!@mkdir($dir,0700)&&!is_dir($dir))||!is_dir($dir)||(fileperms($dir)&0077)!==0||!is_writable($dir))throw new RuntimeException('Waitlist storage unavailable');
    }
    return $dir;
}
function sv_waitlist_transaction(?string $email=null, ?string $plan=null): int {
    if($email!==null&&(!filter_var($email,FILTER_VALIDATE_EMAIL)||strlen($email)>254||!isset(SV_WAITLIST_PLANS[$plan])))throw new InvalidArgumentException('Invalid waitlist entry');
    $dir=sv_waitlist_dir();$p=$dir.'/cloud-waitlist.json';$lock=sv_open_private($dir.'/cloud-waitlist.lock','c');
    try{
        $deadline=microtime(true)+2;
        while(!flock($lock,LOCK_EX|LOCK_NB)){if(microtime(true)>=$deadline)throw new RuntimeException('Waitlist busy');usleep(20000);}
        $entries=[];
        if(file_exists($p)||is_link($p)){
            $fh=sv_open_private($p,'rb');try{$raw=stream_get_contents($fh,SV_STATE_LIMIT+1);}finally{fclose($fh);}
            if(!is_string($raw)||strlen($raw)>SV_STATE_LIMIT)throw new RuntimeException('Waitlist unavailable');
            $entries=json_decode($raw,true,8,JSON_THROW_ON_ERROR);
            if(!is_array($entries)||!array_is_list($entries))throw new RuntimeException('Invalid waitlist');
        }
        $now=time();$valid=[];
        foreach($entries as $entry){
            if(!is_array($entry)||!is_string($entry['email']??null)||!filter_var($entry['email'],FILTER_VALIDATE_EMAIL)||!is_string($entry['plan']??null)||!isset(SV_WAITLIST_PLANS[$entry['plan']])||!is_int($entry['verified_at']??null)||($entry['consent']??null)!=='cloud-launch-v1')throw new RuntimeException('Invalid waitlist record');
            if($entry['verified_at']>$now-SV_WAITLIST_TTL)$valid[strtolower($entry['email'])]=$entry;
        }
        if($email!==null)$valid[strtolower($email)]=['email'=>$email,'plan'=>$plan,'verified_at'=>$now,'consent'=>'cloud-launch-v1'];
        $raw=json_encode(array_values($valid),JSON_THROW_ON_ERROR|JSON_UNESCAPED_SLASHES|JSON_PRETTY_PRINT);
        if(strlen($raw)>SV_STATE_LIMIT)throw new RuntimeException('Waitlist full');
        $tmp=tempnam($dir,'waitlist-');if(!$tmp)throw new RuntimeException('Waitlist unavailable');
        try{
            if(!chmod($tmp,0600))throw new RuntimeException('Waitlist unavailable');
            $fh=sv_open_private($tmp,'wb');try{$offset=0;while($offset<strlen($raw)){$n=fwrite($fh,substr($raw,$offset,65536));if(!$n)throw new RuntimeException('Write failed');$offset+=$n;}if(!fflush($fh)||!fsync($fh))throw new RuntimeException('Sync failed');}finally{fclose($fh);}
            if(!rename($tmp,$p))throw new RuntimeException('Commit failed');
        }finally{if(is_file($tmp))unlink($tmp);}
        return count($valid);
    }finally{flock($lock,LOCK_UN);fclose($lock);}
}
// CLI-only maintenance (daily cron); never expose a public list.
if(PHP_SAPI==='cli' && realpath($_SERVER['SCRIPT_FILENAME']??'')===__FILE__){sv_waitlist_transaction();}
