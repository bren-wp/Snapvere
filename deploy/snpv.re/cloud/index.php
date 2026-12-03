<?php
// Snapvere by Brendigo
declare(strict_types=1);
require __DIR__.'/core.php';
cloud_headers();
?>
<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Snapvere Cloud</title><link rel="icon" href="/favicon.svg"><link rel="stylesheet" href="cloud.css"><script src="cloud.js" defer></script></head>
<body><main><a href="/">SNAPVERE</a><h1>Your media, wherever you go.</h1><p>Optional private cloud storage. Your local Snapvere library remains independent.</p>
<section><h2>Cloud account</h2><form id="login"><label for="token">Account access token</label><input id="token" type="password" autocomplete="off" required maxlength="64"><button type="submit">Connect</button></form>
<p id="status" role="status" aria-live="polite"></p></section>
<section id="library" hidden><div class="toolbar"><h2>My cloud files</h2><button id="disconnect">Disconnect</button></div><p id="quota"></p>
<form id="upload"><label for="media">Add media</label><input type="file" id="media" accept="image/png,image/jpeg,image/gif,image/webp,video/mp4" required><button>Upload</button></form><div id="files"></div></section>
</main></body></html>
