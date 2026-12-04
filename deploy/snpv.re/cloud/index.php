<?php
// Snapvere by Brendigo
declare(strict_types=1);
require __DIR__.'/core.php';
cloud_headers();
?>
<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Snapvere Cloud</title><link rel="icon" href="/favicon.svg"><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="cloud.css"><script src="cloud.js" defer></script></head>
<body><header class="ecosystem-header"><div class="wrap ecosystem-header-inner"><a class="brand" href="https://snapvere.com/"><img class="brand__mark" src="/favicon.svg" alt="" width="42" height="42"> SNAPVERE</a><nav class="ecosystem-nav" aria-label="Snapvere services"><a href="https://snapvere.com/#features">Features</a><a href="https://snapvere.com/#cloud">Cloud</a><a href="https://snpv.re/">Short links</a><a href="https://update.snapvere.com/">Updates</a><a href="https://snapvere.com/download/">Download</a></nav></div></header><main class="cloud-main"><h1>Your media, wherever you go.</h1><p>Optional private cloud storage. Your local Snapvere library remains independent.</p>
<p><a class="btn btn--ghost" href="register.php">Create cloud account</a> <a class="link" href="https://snapvere.com/#cloud">Storage plans</a></p><section><h2>Sign in to your cloud account</h2><div id="auth-options"><form id="device-login"><label for="device-email">Email address</label><input id="device-email" type="email" required autocomplete="email" maxlength="254"><label for="device-password">Password</label><input id="device-password" type="password" required autocomplete="current-password" maxlength="72"><button type="submit">Sign in</button></form><form id="device-mfa" hidden><label for="device-code">Authenticator or recovery code</label><input id="device-code" type="password" required autocomplete="one-time-code" maxlength="32"><button>Verify and sign in</button><button type="button" id="device-cancel">Cancel</button></form><p>Sign in without disconnecting your other devices. Advanced account controls remain available with your private account access key.</p><details><summary>Use an account access key</summary><form id="login"><label for="token">Account access token</label><input id="token" type="password" autocomplete="off" required maxlength="64"><button type="submit">Connect</button></form></details>
<details><summary>Replace a primary access key (advanced)</summary>
<p>Signing in issues a new access token and disconnects other devices using the previous token. Save the new token before signing in.</p>
<form id="email-login"><label for="email-account">Account ID</label><input id="email-account" maxlength="32" required autocomplete="off">
<label for="email-login-address">Verified email</label><input id="email-login-address" type="email" required maxlength="254" autocomplete="email">
<label for="email-login-password">Password</label><input id="email-login-password" type="password" required autocomplete="current-password" maxlength="72">
<label for="email-login-mfa">Authenticator or one-time recovery code (if enabled)</label><input id="email-login-mfa" type="password" maxlength="32" autocomplete="one-time-code">
<label for="email-login-token">New access token</label><input id="email-login-token" readonly required>
<button type="button" id="generate-email-token">Generate token</button><label><input type="checkbox" id="saved-email-token" required> I have saved the new access token and understand it replaces the previous one.</label><button>Sign in</button></form></details>
<details><summary>Activate an invitation</summary>
<form id="activate"><label for="invite">Invitation token</label><input id="invite" type="password" autocomplete="off" required maxlength="64">
<label for="activate-key">New access token — save this securely before activation</label><input id="activate-key" type="text" readonly required>
<button type="button" id="generate-activation">Generate token</button><label><input type="checkbox" id="saved-activation" required> I have saved my new access token.</label><button>Activate account</button></form></details>
<details><summary>Recover account access</summary>
<form id="recover"><label for="recover-account">Account ID</label><input id="recover-account" type="text" maxlength="32" autocomplete="off" required>
<label for="recover-old">Saved recovery code</label><input id="recover-old" type="password" maxlength="64" autocomplete="off" required>
<label for="recover-token">New access token</label><input id="recover-token" readonly required>
<label for="recover-code">New recovery code</label><input id="recover-code" readonly required>
<button id="generate-recovery-pair" type="button">Generate new credentials</button>
<label><input id="saved-recovery-pair" type="checkbox" required> I have saved the new access token and recovery code separately and securely.</label>
<label for="recover-mfa">Authenticator or one-time recovery code (if enabled)</label><input id="recover-mfa" type="password" maxlength="32" autocomplete="one-time-code"><button>Recover account</button></form></details>
</div><p id="status" role="status" aria-live="polite"></p></section>
<section id="library" hidden><div class="toolbar"><h2>My cloud files</h2><button id="disconnect">Disconnect</button></div><p id="quota"></p><p id="account-status"></p><button type="button" id="account-export" hidden>Export account catalog (JSON)</button><div id="billing" hidden><p id="billing-summary" role="status"></p><label id="billing-plan-label" for="billing-plan">Subscription plan</label><select id="billing-plan"><option value="">Default plan / resume checkout</option></select><button type="button" id="checkout">Subscribe with Stripe</button> <button type="button" id="portal" hidden>Manage subscription &amp; invoices</button> <button type="button" id="billing-refresh">Refresh subscription</button></div><details id="rotate-panel"><summary>Change access token</summary>
<form id="rotate"><label for="rotate-key">New access token — save this securely before changing</label><input id="rotate-key" type="text" readonly required>
<button type="button" id="generate-rotation">Generate token</button><label><input type="checkbox" id="saved-rotation" required> I have saved my new access token.</label><button>Change token</button></form></details>
<details id="recovery-settings" hidden><summary>Account recovery</summary>
<p id="recovery-state"></p><p>Keep your account ID and recovery code separately from your access token. Recovery invalidates the old token for every connected device. It cannot bypass account suspension.</p>
<form id="recovery-setup"><label id="recovery-previous-label" for="recovery-previous" hidden>Current recovery code</label><input id="recovery-previous" type="password" maxlength="64" autocomplete="off" hidden>
<label for="recovery-new">New recovery code</label><input id="recovery-new" readonly required>
<button id="generate-recovery-code" type="button">Generate recovery code</button>
<label><input id="saved-recovery-code" type="checkbox" required> I have securely saved my account ID and new recovery code.</label>
<button>Save recovery code</button></form></details>
<details id="identity-settings" hidden><summary>Email identity</summary><p id="identity-state"></p>
<form id="identity-enroll" hidden><label for="identity-email">Email address</label><input id="identity-email" type="email" maxlength="254" autocomplete="email" required>
<label for="identity-password">Password (12–72 bytes)</label><input id="identity-password" type="password" minlength="12" maxlength="72" autocomplete="new-password" required>
<label for="identity-recovery">Saved recovery code</label><input id="identity-recovery" type="password" maxlength="64" autocomplete="off" required><button>Send verification code</button></form>
<form id="identity-verify" hidden><label for="identity-code">Code from your email</label><input id="identity-code" type="password" maxlength="64" autocomplete="one-time-code" required><button>Verify email</button></form></details>
<details id="mfa-settings" hidden><summary>Two-factor authentication</summary><p id="mfa-state"></p>
<form id="mfa-begin"><label for="mfa-password">Current password</label><input id="mfa-password" type="password" required maxlength="72" autocomplete="current-password"><label for="mfa-recovery">Independent account recovery code</label><input id="mfa-recovery" type="password" required maxlength="64" autocomplete="off"><button>Set up authenticator</button></form>
<form id="mfa-confirm" hidden><p>Enter this setup key in your authenticator (time based, six digits, 30 seconds). Save the eight one-time recovery codes separately. They are shown only during setup.</p><pre id="mfa-secret"></pre><pre id="mfa-codes"></pre><label for="mfa-code">Authenticator code</label><input id="mfa-code" required maxlength="6" inputmode="numeric" autocomplete="one-time-code"><label><input id="mfa-saved" type="checkbox" required> I have saved my recovery codes securely.</label><button>Enable two-factor authentication</button></form>
<form id="mfa-disable" hidden><label for="mfa-disable-password">Current password</label><input id="mfa-disable-password" type="password" required maxlength="72" autocomplete="current-password"><label for="mfa-disable-code">Authenticator or one-time recovery code</label><input id="mfa-disable-code" type="password" required maxlength="32" autocomplete="one-time-code"><button>Disable two-factor authentication</button></form></details>
<form id="upload"><label for="media">Add media</label><input type="file" id="media" accept="image/png,image/jpeg,image/gif,image/webp,video/mp4" required><button>Upload</button></form><div id="files"></div><details id="trash-panel" hidden><summary>Cloud Trash</summary><p>Items remain private and count toward storage. Restore them to download or permanently delete them. No automatic purge is configured.</p><div id="trash-files"></div></details></section>
</main><footer class="wrap ecosystem-footer"><span>Snapvere by Brendigo</span><a href="https://snapvere.com/">Home</a><a href="https://snpv.re/">Short links</a><a href="https://update.snapvere.com/">Updates</a><a href="https://snapvere.com/privacy/">Privacy</a><a href="https://snapvere.com/license/">License</a></footer></body></html>
