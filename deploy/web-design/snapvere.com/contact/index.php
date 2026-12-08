<?php
declare(strict_types=1);require __DIR__.'/../core/gate-core.php';sv_session();$err='';$sent=false;$name=$email=$message='';
if($_SERVER['REQUEST_METHOD']==='POST')try{
 sv_check();if(!sv_rate('contact-global','all',80,3600)||!sv_rate('contact-ip',sv_ip(),5,3600))throw new DomainException('Too many requests. Please try again later.');
 $name=sv_post('name');$email=sv_post('email');$message=sv_post('message');
 if(strlen($name)<2||strlen($name)>150||preg_match('/[\r\n]/',$name)||!sv_email($email)||strlen($message)<10||strlen($message)>8000)throw new DomainException('Enter your name, a valid permanent email address and a message of at least 10 characters.');
 if(!sv_rate('contact-email',strtolower($email),3,3600))throw new DomainException('Too many requests. Please try again later.');
 if(!sv_mail(SV_RECIPIENT,'Snapvere contact message',"Name: $name\nEmail: $email\n\nMessage:\n$message\n"))throw new RuntimeException('Mail unavailable');
 $_SESSION['csrf']=bin2hex(random_bytes(32));$sent=true;
}catch(DomainException $e){$err=$e->getMessage();}catch(Throwable $e){$err='Your message could not be sent right now. Please try again later.';error_log('Snapvere contact service failure: '.get_class($e));}
$body=$sent?'<p role="status">Thank you. Your message has been submitted.</p><a class="btn btn--primary" href="/">Back to Snapvere</a>':'<p>Have a question, feedback or need help? Send us a message.</p>'.($err?'<p role="alert" class="sv-error">'.sv_h($err).'</p>':'').'<form method="post">'.sv_fields().'<label for="name">Your name</label><input id="name" name="name" autocomplete="name" maxlength="150" required value="'.sv_h($name).'"><label for="email">Email address</label><input id="email" name="email" type="email" autocomplete="email" maxlength="254" required value="'.sv_h($email).'"><label for="message">Message</label><textarea id="message" name="message" rows="6" minlength="10" maxlength="8000" required>'.sv_h($message).'</textarea><p class="sv-notice">We use the details you submit to respond to your request. See our <a href="/privacy/">Privacy Policy</a>.</p><button class="btn btn--primary" type="submit">Send message</button></form>';
sv_page('Contact us',$body);
