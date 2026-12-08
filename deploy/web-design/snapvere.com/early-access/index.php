<?php
// Snapvere by Brendigo — verified Cloud waitlist, no account or billing.
declare(strict_types=1);
require __DIR__.'/../core/cloud-waitlist.php';
sv_session();
$err='';$done=false;$email='';
$plan=is_string($_GET['plan']??null)&&isset(SV_WAITLIST_PLANS[$_GET['plan']])?$_GET['plan']:'personal';
if(($_SERVER['REQUEST_METHOD']??'')==='POST')try{
    sv_check();
    if(!sv_rate('waitlist-post-ip',sv_ip(),25,3600)||!sv_rate('waitlist-post-global','all',1000,3600))throw new DomainException('Too many requests. Please try again later.');
    $action=sv_post('action');
    if($action==='start'){
        unset($_SESSION['cloud_waitlist_otp']);
        $email=sv_post('email');$plan=sv_post('plan');
        if(!isset(SV_WAITLIST_PLANS[$plan])||sv_post('consent')!=='yes'||!sv_email($email))throw new DomainException('Choose a plan, enter a valid permanent email address and agree to the launch notification.');
        if(!sv_rate('waitlist-mail-ip',sv_ip(),5,3600)||!sv_rate('waitlist-mail-email',strtolower($email),3,3600))throw new DomainException('Too many requests. Please try again later.');
        $code=(string)random_int(100000,999999);
        if(!sv_mail($email,'Snapvere Cloud waitlist verification',"Your verification code is $code.\nIt expires in 10 minutes. Ignore this message if you did not request it."))throw new RuntimeException('Mail unavailable');
        $_SESSION['cloud_waitlist_otp']=['email'=>$email,'plan'=>$plan,'hash'=>password_hash($code,PASSWORD_DEFAULT),'expires'=>time()+600,'attempts'=>0];
    }elseif($action==='verify'){
        $otp=$_SESSION['cloud_waitlist_otp']??null;
        if(!is_array($otp)||$otp['expires']<=time()||$otp['attempts']>=5){unset($_SESSION['cloud_waitlist_otp']);throw new DomainException('Your code has expired. Request a new one.');}
        $_SESSION['cloud_waitlist_otp']['attempts']++;
        $code=sv_post('code');
        if(!preg_match('/\A[0-9]{6}\z/D',$code)||!password_verify($code,$otp['hash'])){if($_SESSION['cloud_waitlist_otp']['attempts']>=5)unset($_SESSION['cloud_waitlist_otp']);throw new DomainException('Incorrect code. Please try again or request a new one.');}
        unset($_SESSION['cloud_waitlist_otp']);
        sv_waitlist_transaction($otp['email'],$otp['plan']);
        $done=true;
    }elseif($action==='cancel'){unset($_SESSION['cloud_waitlist_otp']);}
    else throw new DomainException('Invalid request.');
}catch(DomainException $e){$err=$e->getMessage();}catch(Throwable $e){$err='We could not complete your request right now. Please try again later.';error_log('Snapvere Cloud waitlist failure: '.get_class($e));}
$otp=$_SESSION['cloud_waitlist_otp']??null;
if(is_array($otp)&&$otp['expires']<=time()){unset($_SESSION['cloud_waitlist_otp']);$otp=null;}
$body='<p>Reserve your interest in an upcoming Snapvere Cloud plan. No payment or account is required.</p>'.($err?'<p role="alert" class="sv-error">'.sv_h($err).'</p>':'');
if($done){$body.='<p role="status">You’re on the waitlist! We’ll notify you when your selected plan is ready.</p><a class="btn btn--primary" href="/#cloud-plans">Back to Cloud plans</a>';}
elseif(is_array($otp)){$body.='<p>Enter the six-digit code sent to your email address.</p><form method="post" action="/early-access/">'.sv_fields().'<input type="hidden" name="action" value="verify"><label for="code">Verification code</label><input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required><button class="btn btn--primary" type="submit">Confirm email</button></form><form method="post" action="/early-access/">'.sv_fields().'<input type="hidden" name="action" value="cancel"><button class="btn btn--ghost" type="submit">Use another email or request a new code</button></form>';}
else{$body.='<form method="post" action="/early-access/">'.sv_fields().'<input type="hidden" name="action" value="start"><fieldset><legend>Preferred plan</legend>';foreach(SV_WAITLIST_PLANS as $key=>$name){$body.='<label><input class="sv-inline-choice" type="radio" name="plan" value="'.sv_h($key).'"'.($plan===$key?' checked':'').' required> '.sv_h($name).'</label>';}$body.='</fieldset><label for="email">Email address</label><input id="email" name="email" type="email" autocomplete="email" maxlength="254" required value="'.sv_h($email).'"><label><input class="sv-inline-choice" name="consent" type="checkbox" value="yes" required> Notify me by email when my selected Cloud plan becomes available.</label><p class="sv-notice">See our <a href="/privacy/">Privacy Policy</a>. You can withdraw your consent at any time.</p><button class="btn btn--primary" type="submit">Join waitlist</button></form>';}
sv_page('Cloud early access',$body);
