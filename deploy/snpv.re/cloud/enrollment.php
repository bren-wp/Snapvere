<?php
// Snapvere by Brendigo
declare(strict_types=1);

// Shared CLI/web provisioning. Existing CLI invitations retain their
// historical manual entitlement. New web invitations start upload-disabled.
function cloud_provision(string $root, int $quota, bool $invite, bool $unpaid=false): array {
    if ($quota<1 || ($unpaid && !$invite)) throw new InvalidArgumentException('Invalid provisioning');
    $token=bin2hex(random_bytes(32));
    $account=bin2hex(random_bytes(16));
    $directory=$root.'/account-'.$account;
    if (!mkdir($directory,0700)) throw new RuntimeException('Cannot create account');
    $record=['account'=>$account,'quota'=>$quota];
    if ($invite) {
        $record['kind']='invite';
        $record['expires']=time()+86400;
        if ($unpaid) $record['initialEntitlementExpires']=1;
    }
    cloud_write_json($root.'/token-'.hash('sha256',$token).'.json',$record);
    return ['account'=>$account,'token'=>$token];
}
