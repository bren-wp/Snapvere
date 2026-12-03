<?php
// Snapvere by Brendigo
declare(strict_types=1);

// Operator credentials are separate from customer bearer capabilities.
// Named operators take precedence over the legacy single-operator setting.
function cloud_operator_config(): array {
    $raw = getenv('SNAPVERE_CLOUD_OPERATORS_JSON');
    if ($raw !== false && $raw !== '') {
        if (strlen($raw)>16384) throw new RuntimeException('Invalid operator configuration');
        $users = json_decode($raw, true, 5, JSON_THROW_ON_ERROR);
        if (!is_array($users) || count($users)<1 || count($users)>50) throw new RuntimeException('Invalid operators');
        $hashes = [];
        foreach ($users as $name=>$record) {
            if (!is_string($name) || !preg_match('/\A[a-z][a-z0-9_-]{0,31}\z/D', $name)
                || !is_array($record) || !is_string($record['hash'] ?? null)
                || !preg_match('/\A[0-9a-f]{64}\z/D', $record['hash'])
                || !in_array($record['role'] ?? null, ['admin','support','billing','viewer'], true)
                || isset($hashes[$record['hash']])) throw new RuntimeException('Invalid operator');
            $hashes[$record['hash']] = true;
        }
        return $users;
    }
    $hash = getenv('SNAPVERE_CLOUD_ADMIN_TOKEN_HASH');
    return is_string($hash) && preg_match('/\A[0-9a-f]{64}\z/D', $hash)
        ? ['admin'=>['hash'=>$hash,'role'=>'admin']] : [];
}
function cloud_operator_can(string $role, string $action): bool {
    return match ($action) {
        'suspend','resume' => in_array($role, ['admin','support'], true),
        'entitlement','billing_refresh' => in_array($role, ['admin','billing'], true),
        'invite' => $role === 'admin',
        default => false,
    };
}

// The history lives in the same atomically replaced access record as the
// mutation. It is intentionally bounded; it is not an immutable audit log.
function cloud_operator_history(array $state): array {
    $history = $state['operatorHistory'] ?? [];
    if (!is_array($history) || !array_is_list($history) || count($history)>20) throw new RuntimeException('Invalid operator history');
    foreach ($history as $event) {
        if (!is_array($event) || !is_string($event['actor'] ?? null)
            || !preg_match('/\A[a-z][a-z0-9_-]{0,31}\z/D', $event['actor'])
            || !is_int($event['at'] ?? null) || $event['at']<0
            || !in_array($event['action'] ?? null, ['suspend','resume','entitlement'], true)
            || !is_int($event['quota'] ?? null) || $event['quota']<1
            || !is_int($event['expires'] ?? null) || $event['expires']<0
            || !is_bool($event['suspended'] ?? null)) throw new RuntimeException('Invalid operator history');
    }
    return $history;
}
// Caller must hold the account lock. No provider-managed entitlement changes,
// destructive operations, or quota reduction below the existing stored bytes.
function cloud_operator_update(string $directory, array $state, string $actor, string $action, mixed $quota=null, mixed $expires=null): array {
    if (!preg_match('/\A[a-z][a-z0-9_-]{0,31}\z/D', $actor)) throw new RuntimeException('Invalid operator');
    $history = cloud_operator_history($state);
    if ($action==='entitlement') {
        if (array_key_exists('billing', $state)) throw new DomainException('Provider-managed entitlement');
        $quota = filter_var($quota, FILTER_VALIDATE_INT, ['options'=>['min_range'=>1]]);
        $expires = filter_var($expires, FILTER_VALIDATE_INT, ['options'=>['min_range'=>0]]);
        if ($quota===false || $expires===false) throw new InvalidArgumentException('Invalid entitlement');
        if ($quota<cloud_usage($directory)) throw new DomainException('Quota below existing stored bytes');
        $state['quota']=$quota;
        $state['expires']=$expires;
    } elseif (in_array($action, ['suspend','resume'], true)) {
        $state['suspended']=$action==='suspend';
        if ($state['suspended']) unset($state['sessions'],$state['passwordReset']);
    } else throw new InvalidArgumentException('Invalid operation');
    $history[] = ['actor'=>$actor,'at'=>time(),'action'=>$action,
        'quota'=>$state['quota'],'expires'=>$state['expires'],'suspended'=>$state['suspended']];
    $state['operatorHistory']=array_slice($history,-20);
    cloud_write_access($directory,$state);
    return $state;
}
