<?php
declare(strict_types=1);require __DIR__.'/../core/gate-core.php';sv_session();
$id=isset($_GET['package'])&&is_string($_GET['package'])?$_GET['package']:'';
if(!isset(SV_PACKAGES[$id])){http_response_code(404);sv_page('Choose a download','<p>Choose an installer from the official website.</p><a class="btn btn--primary" href="/#download">View installers</a>');exit;}
[$label,$relative]=SV_PACKAGES[$id];$err='';$stage='email';$pending=$_SESSION['download_pending']??null;
if(is_array($pending)&&$pending['package']===$id&&$pending['expires']>=time())$stage='code';
try{
 if($_SERVER['REQUEST_METHOD']==='POST'){
  sv_check();$action=sv_post('action');
  if($action==='send'){
   if(!sv_rate('verify-global','all',120,3600)||!sv_rate('verify-ip',sv_ip(),8,3600))throw new DomainException('Too many requests. Please try again later.');
   $email=sv_post('email');if(!sv_email($email))throw new DomainException('Enter a valid permanent email address. Temporary or disposable addresses are not accepted.');
   if(!sv_rate('verify-email',strtolower($email),3,3600))throw new DomainException('Too many verification requests. Please try again later.');
   $code=(string)random_int(100000,999999);$salt=bin2hex(random_bytes(16));
   if(!sv_mail($email,'Snapvere download verification',"Your Snapvere verification code is: $code\n\nIt expires in 10 minutes. If you did not request a download, ignore this message."))throw new RuntimeException('Mail unavailable');
   if(!session_regenerate_id(true))throw new RuntimeException('Session unavailable');$_SESSION['download_pending']=['package'=>$id,'email'=>$email,'salt'=>$salt,'hash'=>hash('sha256',$salt.$code),'expires'=>time()+600,'attempts'=>0,'verified'=>false];$stage='code';
  }elseif($action==='verify'){
   if($stage!=='code'||!is_array($pending))throw new DomainException('Request a new verification code.');
   if(!sv_rate('code-ip',sv_ip(),40,3600))throw new DomainException('Too many requests. Please try again later.');
   if(($pending['attempts']??5)>=5){unset($_SESSION['download_pending']);$stage='email';throw new DomainException('Too many attempts. Request a new code.');}
   if(!preg_match('/\A[0-9]{6}\z/D',sv_post('code'))||!hash_equals($pending['hash'],hash('sha256',$pending['salt'].sv_post('code')))){
    $_SESSION['download_pending']['attempts']++;
    if($_SESSION['download_pending']['attempts']>=5){unset($_SESSION['download_pending']);$stage='email';throw new DomainException('Too many attempts. Request a new code.');}
    throw new DomainException('The code is incorrect. Please try again.');
   }
   [$fh,$size]=sv_package($relative);
   $email=$pending['email'];$name=basename($relative);
   if(!sv_mail(SV_RECIPIENT,'Snapvere download',"Verified email: $email\nPackage: $name\nEdition: $label\nRequested at (UTC): ".gmdate('Y-m-d H:i:s')."\n")){fclose($fh);throw new RuntimeException('Mail unavailable');}
   try{sv_state(function(&$s)use($email){$s['downloads']++;$s['downloaders'][hash_hmac('sha256',strtolower($email),$s['secret'])]=time();});}catch(Throwable $e){fclose($fh);throw $e;}
   unset($_SESSION['download_pending']);$_SESSION['csrf']=bin2hex(random_bytes(32));if(!session_write_close()){fclose($fh);throw new RuntimeException('Session commit failed');}header('Content-Type: application/octet-stream');header('Content-Disposition: attachment; filename="'.$name.'"');header('Content-Length: '.$size);header('Accept-Ranges: none');while(!feof($fh)&&!connection_aborted()){ $chunk=fread($fh,65536);if($chunk===false||$chunk==='')break;echo $chunk;flush();}fclose($fh);exit;
  }elseif($action==='reset'){unset($_SESSION['download_pending']);$stage='email';}else throw new DomainException('Invalid request.');
 }
}catch(DomainException $e){$err=$e->getMessage();}catch(Throwable $e){$err='The download service is temporarily unavailable. Please try again later.';error_log('Snapvere download service failure: '.get_class($e));}
$body='<p>'.sv_h($label).' · Free download</p>'.($err!==''?'<p role="alert" class="sv-error">'.sv_h($err).'</p>':'');
if($stage==='code'){$body.='<p>Enter the six-digit code sent to your email address.</p><form method="post">'.sv_fields().'<input type="hidden" name="action" value="verify"><label for="code">Verification code</label><input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" required><button class="btn btn--primary" type="submit">Verify and download</button></form><form method="post">'.sv_fields().'<input type="hidden" name="action" value="reset"><button class="btn btn--ghost" type="submit">Use another email</button></form>';}
else{$body.='<p>Enter your email address to receive a one-time verification code. No account or payment is required.</p><form method="post">'.sv_fields().'<input type="hidden" name="action" value="send"><label for="email">Email address</label><input id="email" name="email" type="email" autocomplete="email" maxlength="254" required><p class="sv-notice">Your email and download details are processed to deliver the download, prevent abuse and maintain download records. See our <a href="/privacy/">Privacy Policy</a>.</p><button class="btn btn--primary" type="submit">Continue</button></form>';}
sv_page('Download Snapvere',$body.'<p class="sv-notice"><a href="/#download">Back to installers</a></p>');
