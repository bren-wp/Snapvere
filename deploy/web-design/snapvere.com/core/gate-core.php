<?php
// Snapvere by Brendigo — server-side download and contact protection.
declare(strict_types=1);
ini_set('display_errors','0');
umask(0077);
const SV_RECIPIENT = 'info@brendigo.com';
const SV_PACKAGES = [
 'windows-exe'=>['Windows Setup EXE','current/Snapvere-Setup.exe'],
 'windows-msi'=>['Windows Setup MSI','current/Snapvere-Setup.msi'],
 'linux-deb'=>['Linux DEB','current/Snapvere-Linux-amd64.deb'],
 'linux-appimage'=>['Linux AppImage','current/Snapvere-Linux-x86_64.AppImage'],
];
function sv_h(string $s):string{return htmlspecialchars($s,ENT_QUOTES|ENT_SUBSTITUTE,'UTF-8');}
function sv_post(string $key):string{return is_string($_POST[$key]??null)?trim($_POST[$key]):'';}
const SV_STATE_LIMIT = 16777216;
function sv_private():string{
 $root=realpath(__DIR__.'/..'); $dir=getenv('SNAPVERE_PRIVATE_DIR')?:dirname($root).'/snapvere-private-r9';
 if(!$root||is_link($dir))throw new RuntimeException('Private storage unavailable');
 if(!is_dir($dir)&&!@mkdir($dir,0700,true)&&!is_dir($dir))throw new RuntimeException('Storage unavailable');
 $real=realpath($dir);$doc=realpath($_SERVER['DOCUMENT_ROOT']??$root);
 if(!$real||!is_dir($real)||!is_writable($real)||(fileperms($real)&0077)!==0)throw new RuntimeException('Private storage unavailable');
 foreach(array_filter([$root,$doc]) as $public)if($real===$public||str_starts_with($real,$public.DIRECTORY_SEPARATOR)||str_starts_with($public,$real.DIRECTORY_SEPARATOR))throw new RuntimeException('Private storage unavailable');
 // The operator must explicitly configure a private location outside all virtual hosts.
 if(!getenv('SNAPVERE_PRIVATE_DIR')&&preg_match('~/(?:public_html|htdocs|wwwroot)(?:/|$)~i',$real))throw new RuntimeException('Explicit private storage required');
 return $real;
}
function sv_open_private(string $path,string $mode){
 if(is_link($path))throw new RuntimeException('Unsafe storage entry');
 $fh=@fopen($path,$mode);if(!$fh)throw new RuntimeException('Storage unavailable');
 $st=fstat($fh);$ls=lstat($path);
 if(!$st||!$ls||($st['mode']&0170000)!==0100000||$st['nlink']!==1||$st['ino']!==$ls['ino']||$st['dev']!==$ls['dev']||($st['mode']&0077)!==0){fclose($fh);throw new RuntimeException('Unsafe storage entry');}
 return $fh;
}
function sv_read_state(string $p):array{
 if(!file_exists($p)&&!is_link($p))return ['secret'=>bin2hex(random_bytes(32)),'downloads'=>0,'downloaders'=>[],'rates'=>[]];
 $fh=sv_open_private($p,'rb');try{$raw=stream_get_contents($fh,SV_STATE_LIMIT+1);}finally{fclose($fh);}
 if(!is_string($raw)||strlen($raw)>SV_STATE_LIMIT)throw new RuntimeException('State unavailable');
 $s=json_decode($raw,true,12,JSON_THROW_ON_ERROR);
 if(!is_array($s)||!is_string($s['secret']??null)||!preg_match('/\A[0-9a-f]{64}\z/D',$s['secret'])||!is_int($s['downloads']??null)||$s['downloads']<0||$s['downloads']>=9007199254740991||!is_array($s['downloaders']??null)||!is_array($s['rates']??null))throw new RuntimeException('Invalid state');
 foreach($s['downloaders'] as $k=>$t)if(!preg_match('/\A[0-9a-f]{64}\z/D',(string)$k)||!is_int($t)||$t<0)throw new RuntimeException('Invalid downloader record');
 foreach($s['rates'] as $k=>$r)if(!preg_match('/\A[a-z-]+:[0-9a-f]{64}\z/D',(string)$k)||!is_array($r)||!is_int($r['until']??null)||!is_int($r['n']??null)||$r['n']<0)throw new RuntimeException('Invalid rate record');
 return $s;
}
function sv_state(callable $fn):mixed{
 $dir=sv_private();$lock=sv_open_private($dir.'/state.lock','c');
 try{$deadline=microtime(true)+2;while(!flock($lock,LOCK_EX|LOCK_NB)){if(microtime(true)>=$deadline)throw new RuntimeException('Storage busy');usleep(20000);}
  $p=$dir.'/state.json';$s=sv_read_state($p);$now=time();
  foreach($s['rates'] as $k=>$r)if($r['until']<=$now)unset($s['rates'][$k]);foreach($s['downloaders'] as $k=>$t)if($t<$now-90*86400)unset($s['downloaders'][$k]);
  $result=$fn($s);$raw=json_encode($s,JSON_THROW_ON_ERROR);if(strlen($raw)>SV_STATE_LIMIT)throw new RuntimeException('Storage capacity reached');
  $tmp=tempnam($dir,'state-');if(!$tmp)throw new RuntimeException('Storage unavailable');
  try{if(!chmod($tmp,0600))throw new RuntimeException('Storage unavailable');$fh=sv_open_private($tmp,'wb');try{$offset=0;$len=strlen($raw);while($offset<$len){$n=fwrite($fh,substr($raw,$offset,65536));if(!$n)throw new RuntimeException('Write failed');$offset+=$n;}if(!fflush($fh)||!fsync($fh))throw new RuntimeException('Sync failed');}finally{fclose($fh);}if(!rename($tmp,$p))throw new RuntimeException('Commit failed');}finally{if(is_file($tmp))unlink($tmp);}return $result;
 }finally{flock($lock,LOCK_UN);fclose($lock);}
}
function sv_rate(string $kind,string $key,int $max,int $seconds):bool{return sv_state(function(&$s)use($kind,$key,$max,$seconds){$id=$kind.':'.hash_hmac('sha256',$key,$s['secret']);$r=$s['rates'][$id]??['n'=>0,'until'=>time()+$seconds];if($r['n']>=$max)return false;$r['n']++;$s['rates'][$id]=$r;return true;});}
function sv_ip():string{$ip=$_SERVER['REMOTE_ADDR']??'';return is_string($ip)&&filter_var($ip,FILTER_VALIDATE_IP)?$ip:'unknown';}
function sv_tls():bool{return ($_SERVER['HTTPS']??'')==='on'||($_SERVER['HTTPS']??'')==='1';}
function sv_request_limit():void{
 $method=$_SERVER['REQUEST_METHOD']??'';
 if(!in_array($method,['GET','HEAD','POST'],true)){header('Allow: GET, HEAD, POST');http_response_code(405);exit;}
 if(!sv_tls()){http_response_code(403);header('Content-Type: text/plain; charset=UTF-8');echo 'HTTPS required';exit;}
 if($method==='POST'){
  $len=$_SERVER['CONTENT_LENGTH']??'';$type=strtolower(trim(explode(';',$_SERVER['CONTENT_TYPE']??'',2)[0]));
  if(!preg_match('/\A[0-9]{1,6}\z/D',(string)$len)||(int)$len>65536||(int)$len<1||isset($_SERVER['HTTP_TRANSFER_ENCODING'])){http_response_code(413);exit;}
  if($type!=='application/x-www-form-urlencoded'){http_response_code(415);exit;}
 }
}
function sv_email(string $email):bool{
 if(strlen($email)>254||preg_match('/[\r\n]/',$email)||!filter_var($email,FILTER_VALIDATE_EMAIL))return false;
 $domain=strtolower(substr(strrchr($email,'@'),1));$local=strtolower(substr($email,0,strrpos($email,'@')));
 if(preg_match('/^(?:spam|trash|fake|test|noreply|no-reply)(?:[._+\-]?\d+)?$/',$local))return false;
 $blocked=file(__DIR__.'/disposable-domains.txt',FILE_IGNORE_NEW_LINES|FILE_SKIP_EMPTY_LINES);if($blocked===false)throw new RuntimeException('Email validation unavailable');
 $parts=explode('.',$domain);while(count($parts)>=2){if(in_array(implode('.',$parts),$blocked,true))return false;array_shift($parts);}
 if(preg_match('/(?:^|[.-])(?:10minutemail|tempmail|temp-mail|mailinator|guerrillamail|disposablemail|throwawaymail)(?:[.-]|$)/',$domain))return false;
 // A real mail exchanger is required; reject explicit null MX (RFC 7505).
 $hosts=[];$weights=[];if(getmxrr($domain,$hosts,$weights)){return (bool)array_filter($hosts,fn($h)=>trim($h,'.')!=='');}
 return false;
}
function sv_mail(string $to,string $subject,string $body):bool{
 $from=getenv('SNAPVERE_MAIL_FROM')?:'no-reply@snapvere.com';if(!filter_var($from,FILTER_VALIDATE_EMAIL)||preg_match('/[\r\n]/',$from))throw new RuntimeException('Mail configuration unavailable');
 return @mail($to,$subject,$body,['From'=>$from,'Content-Type'=>'text/plain; charset=UTF-8','Content-Transfer-Encoding'=>'8bit']);
}
function sv_session():void{
 sv_request_limit();
 ini_set('session.use_strict_mode','1');ini_set('session.use_only_cookies','1');session_name('snapvere_web_gate');
 session_set_cookie_params(['lifetime'=>0,'path'=>'/','secure'=>true,'httponly'=>true,'samesite'=>'Lax']);if(!session_start()){http_response_code(503);exit;} 
 $_SESSION['csrf']??=bin2hex(random_bytes(32));header('Cache-Control: no-store');header('X-Content-Type-Options: nosniff');header('X-Frame-Options: DENY');header('Referrer-Policy: no-referrer');header('X-Robots-Tag: noindex, nofollow');header("Content-Security-Policy: default-src 'none'; style-src 'self'; img-src 'self' data:; font-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'");
}
function sv_check():void{if(!is_string($_SESSION['csrf']??null)||!preg_match('/\A[0-9a-f]{64}\z/D',sv_post('csrf'))||!hash_equals($_SESSION['csrf'],sv_post('csrf'))||sv_post('website')!=='')throw new DomainException('Please reload the page and try again.');}
function sv_fields():string{return '<input type="hidden" name="csrf" value="'.sv_h($_SESSION['csrf']).'"><div class="sv-trap" aria-hidden="true"><label>Website<input name="website" tabindex="-1" autocomplete="off"></label></div>';}
function sv_page(string $title,string $body):void{$meta=$title==='Contact us'?'<meta name="description" content="Contact Snapvere support for help with downloads, the desktop app and your account."><link rel="canonical" href="https://snapvere.com/contact/"><meta property="og:type" content="website"><meta property="og:site_name" content="Snapvere"><meta property="og:title" content="Contact Snapvere Support"><meta property="og:description" content="Get help with Snapvere downloads, the desktop application or your account."><meta property="og:url" content="https://snapvere.com/contact/"><meta property="og:image" content="https://snapvere.com/assets/slike/og.png"><meta property="og:image:alt" content="Snapvere by Brendigo"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="Contact Snapvere Support"><meta name="twitter:description" content="Get help with Snapvere downloads, the desktop application or your account."><meta name="twitter:image" content="https://snapvere.com/assets/slike/og.png"><meta name="robots" content="max-image-preview:large">':'<meta name="robots" content="noindex,follow">';if($title==='Contact us'&&in_array($_SERVER['REQUEST_METHOD']??'', ['GET','HEAD'],true))header_remove('X-Robots-Tag');else header('X-Robots-Tag: noindex, follow');echo '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'.sv_h($title).' | Snapvere</title>'.$meta.'<link rel="icon" href="/assets/slike/favicon.svg"><link rel="stylesheet" href="/assets/css/styles.css"><link rel="stylesheet" href="/assets/css/gate.css"><link rel="stylesheet" href="/assets/css/brand.css?v=15"></head><body><a class="skip-link" href="#main-content">Skip to content</a><header id="top" class="ecosystem-header"><div class="wrap ecosystem-header-inner"><a class="brand" href="/"><img class="brand__mark" src="/assets/slike/favicon.svg" alt="" width="42" height="42"> SNAPVERE</a><nav class="ecosystem-nav" aria-label="Main navigation"><a href="/#features">Features</a><a href="/#cloud">Cloud</a><a href="/#download">Download</a></nav></div></header><main class="wrap sv-main" id="main-content"><section class="sv-card"><p class="kicker">SNAPVERE BY BRENDIGO</p><h1>'.sv_h($title).'</h1>'.$body.'</section></main><footer class="ecosystem-footer" aria-label="Site footer"><div class="wrap footer-inner"><div class="footer-grid"><div class="footer-brand"><a class="footer-logo" href="https://snapvere.com/" aria-label="Snapvere home"><img src="/assets/slike/favicon.svg" alt="" width="40" height="40"><strong>SNAPVERE</strong></a><p>Capture. Edit. Done.</p><p class="footer-description">Your screen, your story, your workspace.</p></div><div class="footer-group"><h2>Product</h2><ul><li><a href="https://snapvere.com/#features">Features</a></li><li><a href="https://snapvere.com/#download">Download</a></li><li><a href="https://snapvere.com/#cloud">Cloud</a></li></ul></div><div class="footer-group"><h2>Support</h2><ul><li><a href="https://snapvere.com/#faq">Help &amp; FAQ</a></li><li><a href="https://snapvere.com/contact/">Contact</a></li><li><a href="https://update.snapvere.com/">Updates</a></li></ul></div><div class="footer-group"><h2>Legal</h2><ul><li><a href="https://snapvere.com/privacy/">Privacy policy</a></li><li><a href="https://snapvere.com/license/">Software license</a></li></ul></div></div><div class="footer-bottom"><p>© 2026 Snapvere by <a href="https://brendigo.com/">Brendigo</a>. All rights reserved.</p><a class="footer-top" href="#top">Back to top <span aria-hidden="true">↑</span></a></div></div></footer></body></html>';}

const SV_PACKAGE_HASHES = [
 'Snapvere-Portable.exe'=>'bb8ced280b3d93a64f8827375d5df21f59471807ff796cc172a925191cac1c70',
 'Snapvere-Setup.exe'=>'e166260418bb6d818a5e44e43315453097ce7bb64c222865c977f2f0d402130d',
 'Snapvere-Setup.msi'=>'f15435791fd90143589d4653801ce3bb2b4080bc703037ab767e909f71dc4fd2',
 'current/Snapvere-Setup.exe'=>'4209931f0ea417ffbabf8043530d8d84566efab8b486c9a7fe524fb0473ea278',
 'current/Snapvere-Setup.msi'=>'f94436d378efabb17a189ad1b2b0202af941d66246940e1ef6c07739cd883e23',
 'current/Snapvere-Linux-amd64.deb'=>'0017377538c58291998a251c49351a600528d929fb15e983c039026a619ac8d5',
 'current/Snapvere-Linux-x86_64.AppImage'=>'283206bcd4e4de36ca14397d8351e1f072f40f49b0a8d6da2e076a05ee57e93a',
];
function sv_package(string $relative):array{
 $base=realpath(__DIR__.'/../files');$path=$base.'/'.$relative;
 if(!$base||!isset(SV_PACKAGE_HASHES[$relative])||realpath($path)!==$path||is_link($path))throw new RuntimeException('Package unavailable');
 $before=lstat($path);$fh=@fopen($path,'rb');if(!$before||!$fh)throw new RuntimeException('Package unavailable');
 try{$st=fstat($fh);if(!$st||($st['mode']&0170000)!==0100000||$st['nlink']!==1||$st['ino']!==$before['ino']||$st['dev']!==$before['dev']||$st['size']<1)throw new RuntimeException('Package unavailable');
  $h=hash_init('sha256');$count=hash_update_stream($h,$fh,$st['size']+1);if($count!==$st['size']||!hash_equals(SV_PACKAGE_HASHES[$relative],hash_final($h))||!rewind($fh))throw new RuntimeException('Package integrity failed');
  return [$fh,$st['size']];
 }catch(Throwable $e){fclose($fh);throw $e;}
}
