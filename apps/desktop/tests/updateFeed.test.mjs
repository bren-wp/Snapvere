// Snapvere by Brendigo
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseVersion, isNewerVersion, parseUpdateManifest, checkForUpdates,
  UPDATE_PRODUCT, UPDATE_FEED_URL, OFFICIAL_DOWNLOAD_URL, canCheckWindowsUpdates } from '../src/lib/updateFeed.ts';

test('accepts numeric versions and compares all components, not strings', () => {
  assert.deepEqual(parseVersion('2.10.0'), [2, 10, 0]);
  assert.equal(parseVersion('2.1.0-beta'), null);
  assert.equal(parseVersion('02.1.0'), null);
  assert.equal(parseVersion('9999999.1.0'), null);
  assert.equal(isNewerVersion('0.2.20', '0.2.19'), true);
  assert.equal(isNewerVersion('0.2.9', '0.2.19'), false);
  assert.equal(isNewerVersion('0.2.19', '0.2.19'), false);
  assert.equal(isNewerVersion('1.0.0', '0.99.99'), true);
});

test('accepts only Tauri-Windows edition and official download host', () => {
  assert.equal(OFFICIAL_DOWNLOAD_URL, 'https://snapvere.com/download/tauri/');
  const valid = { product: UPDATE_PRODUCT, version: '0.2.20', download_url: OFFICIAL_DOWNLOAD_URL,
    notes: 'Bug fixes' };
  assert.deepEqual(parseUpdateManifest(valid, '0.2.19'), {version:'0.2.20', notes:'Bug fixes'});
  assert.equal(parseUpdateManifest(valid, '0.2.21'), null);
  assert.throws(() => parseUpdateManifest({...valid, product:'snapvere-winui-windows'}, '0.2.19'));
  assert.throws(() => parseUpdateManifest({...valid, download_url:'https://github.com/example'}, '0.2.19'));
  assert.throws(() => parseUpdateManifest({...valid, download_url:'https://snapvere.com/download/'}, '0.2.19'));
  assert.throws(() => parseUpdateManifest({...valid, download_url:'https://snapvere.com/files/Snapvere-Setup.exe'}, '0.2.19'));
  assert.throws(() => parseUpdateManifest({...valid, notes:'x'.repeat(900)}, '0.2.19'));
  assert.throws(() => parseUpdateManifest([], '0.2.19'));
});

test('checks only update.snapvere.com without credentials or redirects', async () => {
  const prior = globalThis.fetch;
  try {
    globalThis.fetch = async (url, options) => {
      assert.equal(url, UPDATE_FEED_URL);
      assert.equal(options.method, 'GET');
      assert.equal(options.credentials, 'omit');
      assert.equal(options.redirect, 'error');
      assert.equal(options.referrerPolicy, 'no-referrer');
      return new Response(JSON.stringify({product:UPDATE_PRODUCT, version:'0.2.20'}), {
        status: 200, headers:{'content-type':'application/json'}
      });
    };
    assert.deepEqual(await checkForUpdates('0.2.19'), {version:'0.2.20', notes:''});
  } finally {
    globalThis.fetch = prior;
  }
});

test('rejects HTML, failures and oversized response without changing product state', async () => {
  const prior = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response('<html>fake</html>', {
      status:200, headers:{'content-type':'text/html'}
    });
    await assert.rejects(checkForUpdates('0.2.19'), /Unexpected update response/);
    globalThis.fetch = async () => new Response('{}', {
      status:200, headers:{'content-type':'application/json', 'content-length':'20000'}
    });
    await assert.rejects(checkForUpdates('0.2.19'), /too large/);
    globalThis.fetch = async () => new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(12_000));
        controller.close();
      },
    }), {status: 200, headers:{'content-type':'application/json'}});
    await assert.rejects(checkForUpdates('0.2.19'), /too large/);
  } finally {
    globalThis.fetch = prior;
  }
});

test('dismissed update banner stays closed for the same version and returns on a new release', async () => {
  const { shouldShowReleaseNotice } = await import('../src/lib/updateFeed.ts');
  assert.equal(shouldShowReleaseNotice(null, null), false);
  assert.equal(shouldShowReleaseNotice({version:'0.2.25', notes:''}, null), true);
  assert.equal(shouldShowReleaseNotice({version:'0.2.25', notes:''}, '0.2.25'), false);
  assert.equal(shouldShowReleaseNotice({version:'0.2.26', notes:''}, '0.2.25'), true);
});

test("update feed is offline until the user explicitly opts in", async () => {
  const { autoUpdateChecksEnabled } = await import('../src/lib/updateFeed.ts');
  assert.equal(autoUpdateChecksEnabled(null), false);
  assert.equal(autoUpdateChecksEnabled('true'), true);
  assert.equal(autoUpdateChecksEnabled('false'), false);
  assert.equal(autoUpdateChecksEnabled('old-preference'), false);
  assert.equal(autoUpdateChecksEnabled('TRUE'), false);
  assert.equal(autoUpdateChecksEnabled(''), false);
});

test('native update channel rejects Linux and unknown OS before any Windows feed request', () => {
  assert.equal(canCheckWindowsUpdates('windows'), true);
  for (const platform of ['linux', 'macos', '', null]) {
    assert.equal(canCheckWindowsUpdates(platform), false, String(platform));
  }
});

test('rejects misleading media types and malformed content lengths', async () => {
  const prior = globalThis.fetch;
  try {
    const body = JSON.stringify({product:UPDATE_PRODUCT, version:'0.2.35'});
    for (const type of ['application/json-patch+json', 'application/json+xml', 'application/json, text/html']) {
      globalThis.fetch = async () => new Response(body, {headers:{'content-type':type}});
      await assert.rejects(checkForUpdates('0.2.34'), /Unexpected update response/);
    }
    for (const length of ['-1', '1e2', '0x20', '1.5', '']) {
      globalThis.fetch = async () => new Response(body, {
        headers:{'content-type':'application/json', 'content-length':length}
      });
      await assert.rejects(checkForUpdates('0.2.34'), /Invalid update content length/);
    }
    globalThis.fetch = async () => new Response(body, {
      headers:{'content-type':'Application/JSON; charset=utf-8'}
    });
    assert.deepEqual(await checkForUpdates('0.2.34'), {version:'0.2.35', notes:''});
  } finally {
    globalThis.fetch = prior;
  }
});

test('accepts bounded fragmented JSON at the byte limit and rejects overflow', async () => {
  const prior = globalThis.fetch;
  try {
    const json = JSON.stringify({product:UPDATE_PRODUCT, version:'0.2.35'});
    const payload = new TextEncoder().encode(json.padEnd(8192, ' '));
    for (const overflow of [false, true]) {
      globalThis.fetch = async () => new Response(new ReadableStream({
        start(controller) {
          for (let offset = 0; offset < payload.length; offset += 17) {
            controller.enqueue(new Uint8Array(0));
            controller.enqueue(payload.subarray(offset, offset + 17));
          }
          if (overflow) controller.enqueue(new Uint8Array([32]));
          controller.close();
        },
      }), {headers:{'content-type':'application/json'}});
      if (overflow) await assert.rejects(checkForUpdates('0.2.34'), /too large/);
      else assert.deepEqual(await checkForUpdates('0.2.34'), {version:'0.2.35', notes:''});
    }
  } finally {
    globalThis.fetch = prior;
  }
});

test('version validation rejects extra characters and bounds the input', () => {
  for (const value of ['1.2.3\n', '1.2.3\r', '1.2.3 ', '1.'.repeat(1000)]) {
    assert.equal(parseVersion(value), null);
  }
  assert.deepEqual(parseVersion('999999.999999.999999'), [999999, 999999, 999999]);
});


test("delta catalog isolates platforms and exact base versions and rejects retired packages", async () => {
  const {PATCH_PRODUCT,updateTarget,packageNames,updateDownloadUrl}=await import('../src/lib/updateFeed.ts');
  const targets=[updateTarget("windows",true),updateTarget("linux",true)];
  const packages=targets.flatMap(target=>packageNames(target).map(name=>({name,size:1500000,sha256:"a".repeat(64),kind:"delta",from:"0.2.38"})));
  const manifest={product:PATCH_PRODUCT,version:"0.2.39",channel:"stable",packages};
  for(const target of targets){
    const update=parseUpdateManifest(manifest,"0.2.38",target);
    assert.deepEqual(update.packages.map(item=>item.name),packageNames(target));
    const url=new URL(updateDownloadUrl(update.version,update.packages[0].name,target,"0.2.38"));
    assert.equal(url.origin,"https://update.snapvere.com");
    assert.equal(url.searchParams.get("from"),"0.2.38");
    assert.equal(url.searchParams.get("package"),update.packages[0].name);
    for(const name of ["Snapvere-Portable.exe","Snapvere-Pro-Setup.exe","Snapvere-Linux-x86_64.AppImage","Snapvere-Linux-amd64.deb","../evil.exe"]) assert.throws(()=>updateDownloadUrl("0.2.39",name,target,"0.2.38"));
  }
  assert.equal(updateTarget("macos",true),null);
  for(const os of ["windows","linux"]) assert.equal(updateTarget(os,false),null);
  for(const name of ["Snapvere-Pro-Update.exe","Snapvere-Pro-Linux-Update.svpatch"]){
    assert.throws(()=>parseUpdateManifest({...manifest,packages:[{...packages[0],name}]},"0.2.38",targets[0]));
  }
  assert.throws(()=>parseUpdateManifest({...manifest,product:UPDATE_PRODUCT},"0.2.38",targets[0]));
  assert.deepEqual(parseUpdateManifest({...manifest,packages:[]},"0.2.38",targets[0]).packages,[]);
  assert.deepEqual(parseUpdateManifest(manifest,"0.2.37",targets[0]).packages,[]);
  assert.throws(()=>parseUpdateManifest({...manifest,packages:packages.map((p,i)=>i===0?{...p,name:"Snapvere-Setup.exe"}:p)},"0.2.38",targets[0]));
  assert.equal(parseUpdateManifest(manifest,"0.2.39",targets[0]),null);
});

test("installed update feed authenticates exact catalog bytes and fails closed without a provisioned key", async () => {
  const {authenticateUpdateCatalog, PATCH_PRODUCT}=await import('../src/lib/updateFeed.ts');
  const keys=await crypto.subtle.generateKey("Ed25519",true,["sign","verify"]);
  const key=Buffer.from(await crypto.subtle.exportKey("raw",keys.publicKey)).toString("hex");
  const catalog={product:PATCH_PRODUCT,version:"0.2.40",channel:"stable",packages:[
    {name:"Snapvere-Update.exe",kind:"delta",size:500000,sha256:"a".repeat(64),from:"0.2.39"}]};
  const signed=JSON.stringify(catalog);
  const signature=Buffer.from(await crypto.subtle.sign("Ed25519",keys.privateKey,new TextEncoder().encode("Snapvere signed catalog v1\n"+signed))).toString("hex");
  const envelope={signed,signature};
  assert.deepEqual(await authenticateUpdateCatalog(envelope,key),catalog);
  await assert.rejects(authenticateUpdateCatalog(envelope,undefined));
  await assert.rejects(authenticateUpdateCatalog(catalog,key));
  await assert.rejects(authenticateUpdateCatalog({...envelope,signed:signed+" "},key));
  await assert.rejects(authenticateUpdateCatalog({...envelope,signature:"0".repeat(128)},key));
  await assert.rejects(authenticateUpdateCatalog({...envelope,packages:catalog.packages},key));
  assert.deepEqual(await authenticateUpdateCatalog({...catalog,packages:[]},undefined),{...catalog,packages:[]});
  const prior=globalThis.fetch;
  try{
    globalThis.fetch=async()=>Response.json(catalog);
    await assert.rejects(checkForUpdates("0.2.39",undefined,{os:"windows",edition:"free"}),/Unsigned/);
  }finally{globalThis.fetch=prior;}
});


test("in-app update download splits received bytes and never commits invalid responses",async t=>{
 const {downloadUpdatePackage}=await import('../src/lib/updateFeed.ts');
 const size=131079,entry={name:"Snapvere-Update.exe",kind:"delta",size,sha256:"a".repeat(64),from:"1.0.0"};
 const target={os:"windows",edition:"free"},signal=new AbortController().signal;
 const chunks=[],states=[];
 const sink={write:async(offset,encoded)=>{chunks.push([offset,Buffer.from(encoded,"base64").length]);},
 finish:async()=>{states.push("finish");},abort:async()=>{states.push("abort");}};
 const mock=t.mock.method(globalThis,"fetch",async(url,options)=>{
  assert.equal(new URL(url).origin,"https://update.snapvere.com");
  assert.equal(options.redirect,"error");assert.equal(options.credentials,"omit");
  return new Response(new Uint8Array(size),{headers:{"Content-Type":"application/octet-stream","Content-Length":String(size)}});
 });
 await downloadUpdatePackage("1.0.1",target,entry,"1.0.0",signal,sink,()=>{});
 assert.deepEqual(chunks,[[0,65536],[65536,65536],[131072,7]]);
 assert.deepEqual(states,["finish"]);
 mock.mock.mockImplementation(async()=>new Response(new Uint8Array(2),{headers:{"Content-Type":"application/octet-stream","Content-Length":String(size)}}));
 await assert.rejects(downloadUpdatePackage("1.0.1",target,entry,"1.0.0",signal,sink,()=>{}),/Incomplete/);
 assert.deepEqual(states,["finish","abort"]);
});

test("signed full installer catalog has a distinct identity and compatible Windows version range", async () => {
  const {INSTALLER_PRODUCT,PATCH_PRODUCT,authenticateUpdateCatalog,parseUpdateManifest}=await import('../src/lib/updateFeed.ts');
  const target={os:"windows",edition:"free"};
  const catalog={product:INSTALLER_PRODUCT,version:"1.0.11",channel:"stable",packages:[
    {name:"Snapvere-Update.exe",kind:"installer",size:5000000,sha256:"a".repeat(64),from:"1.0.2"}
  ]};
  assert.equal(parseUpdateManifest(catalog,"1.0.10",target).packages[0].kind,"installer");
  assert.deepEqual(parseUpdateManifest(catalog,"1.0.1",target).packages,[]);
  assert.deepEqual(parseUpdateManifest(catalog,"1.0.10",{os:"linux",edition:"free"}).packages,[]);
  assert.equal(parseUpdateManifest(catalog,"1.0.11",target),null);
  assert.throws(()=>parseUpdateManifest({...catalog,product:PATCH_PRODUCT},"1.0.10",target));
  await assert.rejects(authenticateUpdateCatalog(catalog,undefined));
});

test("unsigned full NSIS candidate is bounded, version-specific and never redirects", async () => {
  const {PATCH_PRODUCT,updateTarget,updateDownloadUrl}=await import('../src/lib/updateFeed.ts');
  const target=updateTarget("windows",true);
  const old=globalThis.fetch;
  const entry={name:"Snapvere-Update.exe",distribution:"windows-nsis-upgrade",path:"/releases/v1.0.14/Snapvere-Update.exe",size:2000000,sha256:"a".repeat(64)};
  const catalog={product:"snapvere-full-release-v1",channel:"stable",version:"1.0.14",release_id:123,source_sha:"b".repeat(40),
    packages:[entry,...[
      ["windows-nsis","Snapvere-Setup.exe"],
      ["windows-msi","Snapvere-Setup.msi"],
      ["windows-portable","Snapvere-Portable.exe"],
      ["linux-deb-amd64","Snapvere-Linux-amd64.deb"],
      ["linux-appimage-x86_64","Snapvere-Linux-x86_64.AppImage"]
    ].map(([distribution,name])=>({distribution,name,path:"/releases/v1.0.14/"+name,size:2000000,sha256:"a".repeat(64)}))]};
  const response=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json"}});
  try {
    let calls=0;
    globalThis.fetch=async (url,options)=>{
      assert.equal(options.redirect,"error");
      assert.equal(options.credentials,"omit");
      calls++;
      if(url===UPDATE_FEED_URL)return response({product:PATCH_PRODUCT,channel:"stable",version:"1.0.14",packages:[]});
      assert.equal(url,"https://update.snapvere.com/release-assets.json");
      return response(catalog);
    };
    const result=await checkForUpdates("1.0.13",undefined,target,true);
    assert.equal(calls,2);
    assert.equal(result.packages[0].fullRelease,true);
    assert.equal(result.signedCatalog,undefined);
    assert.equal(JSON.parse(result.fullCatalog).release_id,123);
    assert.equal(updateDownloadUrl(result.version,entry.name,target,"1.0.13",true),"https://update.snapvere.com/releases/v1.0.14/Snapvere-Update.exe");
    entry.path="/evil.exe";
    await assert.rejects(checkForUpdates("1.0.13",undefined,target,true),/Invalid full release inventory package/);
    const portable=await checkForUpdates("1.0.13",undefined,target,false);
    assert.deepEqual(portable.packages,[]);
  } finally {globalThis.fetch=old;}
});

test("one-click Windows updater seeks a full installer even when a delta matches", async () => {
  const {needsFullInstallerInventory, updateTarget}=await import('../src/lib/updateFeed.ts');
  const windows=updateTarget("windows",true);
  const linux=updateTarget("linux",true);
  const delta={name:"Snapvere-Update.exe",kind:"delta",size:2000000,sha256:"a".repeat(64),from:"1.0.19"};
  const candidate={version:"1.0.20",notes:"",packages:[delta]};
  assert.equal(needsFullInstallerInventory(candidate,windows,true),true);
  assert.equal(needsFullInstallerInventory({...candidate,packages:[]},windows,true),true);
  assert.equal(needsFullInstallerInventory({...candidate,packages:[{...delta,kind:"installer"}]},windows,true),false);
  assert.equal(needsFullInstallerInventory(candidate,windows,false),false);
  assert.equal(needsFullInstallerInventory(candidate,linux,true),false);
  assert.equal(needsFullInstallerInventory(candidate,undefined,true),false);
  assert.equal(needsFullInstallerInventory(null,windows,true),false);
});

test("cancel during native verification revokes the prepared update session",async t=>{
  const {downloadUpdatePackage}=await import('../src/lib/updateFeed.ts');
  const active=new AbortController();
  const entry={name:"Snapvere-Update.exe",kind:"installer",size:3,sha256:"a".repeat(64),from:"1.0.19",fullRelease:true};
  const target={os:"windows",edition:"free"};
  const events=[];
  t.mock.method(globalThis,"fetch",async()=>new Response(new Uint8Array([1,2,3]),{
    headers:{"Content-Type":"application/octet-stream","Content-Length":"3"}
  }));
  const sink={
    write:async(offset,encoded)=>{events.push(["write",offset,Buffer.from(encoded,"base64").length]);},
    finish:async()=>{events.push("finish");active.abort();},
    abort:async()=>{events.push("abort");}
  };
  await assert.rejects(downloadUpdatePackage("1.0.20",target,entry,"1.0.19",active.signal,sink,()=>{}),{name:"AbortError"});
  assert.deepEqual(events,[["write",0,3],"finish","abort"]);
});

test("full installer discovery accepts post-MSI release inventory and rejects retired MSI", async t => {
  const {PATCH_PRODUCT,updateTarget}=await import('../src/lib/updateFeed.ts');
  const target=updateTarget("windows",true);
  const version="1.0.20";
  const formats=[
    ["windows-nsis","Snapvere-Setup.exe"],
    ["windows-portable","Snapvere-Portable.exe"],
    ["linux-deb-amd64","Snapvere-Linux-amd64.deb"],
    ["linux-appimage-x86_64","Snapvere-Linux-x86_64.AppImage"],
    ["windows-nsis-upgrade","Snapvere-Update.exe"],
  ];
  const packages=formats.map(([distribution,name])=>({
    distribution,name,path:"/releases/v"+version+"/"+name,size:2000000,sha256:"a".repeat(64)
  }));
  const inventory={product:"snapvere-full-release-v1",channel:"stable",version,
    release_id:123,source_sha:"b".repeat(40),packages};
  t.mock.method(globalThis,"fetch",async url=>Response.json(url===UPDATE_FEED_URL
    ?{product:PATCH_PRODUCT,channel:"stable",version,packages:[]}:inventory));
  const result=await checkForUpdates("1.0.19",undefined,target,true);
  assert.equal(result.packages.length,1);
  assert.equal(result.packages[0].name,"Snapvere-Update.exe");
  assert.equal(result.packages[0].fullRelease,true);
  packages.push({distribution:"windows-msi",name:"Snapvere-Setup.msi",
    path:"/releases/v"+version+"/Snapvere-Setup.msi",size:2000000,sha256:"a".repeat(64)});
  await assert.rejects(checkForUpdates("1.0.19",undefined,target,true),/Invalid full release inventory/);
  packages.pop();
  const original=packages[0];
  for (const invalid of [
    {...packages[1]},
    {...original,name:"Snapvere-Setup.msi",path:"/releases/v"+version+"/Snapvere-Setup.msi"},
    {...original,path:"/evil.exe"},
    {...original,sha256:"0".repeat(63)},
    {...original,size:0},
    {...original,unexpected:true},
  ]) {
    packages[0]=invalid;
    await assert.rejects(checkForUpdates("1.0.19",undefined,target,true),/Invalid full release inventory package/);
  }
  packages[0]=original;
  packages.shift();
  await assert.rejects(checkForUpdates("1.0.19",undefined,target,true),/Invalid full release inventory/);
});
