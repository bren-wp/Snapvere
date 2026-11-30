// Snapvere by Brendigo
import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm,mkdir,writeFile,readFile,stat,readdir,symlink,rename} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createHash,createHmac} from "node:crypto";
import {createShareServer,createGrant,purgeExpired,purgeExpiredAuxiliary} from "./server.mjs";
test("one-use upload, private retrieval, range, revocation and expiry",async()=>{
 const storage=await mkdtemp(join(tmpdir(),"snapvere-share-")),key="test-only-secret-12345678901234567890";let clock=1700000000000;
 const server=await createShareServer({legacyUploads:true,storage,key,now:()=>clock});
 await new Promise(r=>server.listen(0,"127.0.0.1",r));
 const base="http://127.0.0.1:"+server.address().port;
 const png=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR1sAAAAASUVORK5CYII=","base64");
 const upload=(grant,body=png)=>fetch(base+"/api/v1/shares",{method:"POST",headers:{Authorization:"Bearer "+grant,"Content-Type":"image/png","X-Share-TTL":"3600"},body});
 try{
  assert.equal((await upload("invalid")).status,401);
  const grant=createGrant(key,clock+3600000);
  for(let i=0;i<8;i++){
   assert.equal((await upload(grant,Buffer.from("invalid"))).status,415);
   assert.equal((await readdir(storage)).some(name=>name.startsWith("pending-")),false);
  }
  const created=await upload(grant);assert.equal(created.status,201);
  const share=await created.json();assert.match(share.url,/^https:\/\/snpv\.re\/[A-Za-z0-9_-]{43}$/);
  assert.equal((await upload(grant)).status,409);
  const recover=code=>fetch(base+"/api/v1/shares/recover",{method:"POST",headers:{Authorization:"Bearer "+code}});
  assert.equal((await recover("invalid")).status,401);
  assert.equal((await recover(createGrant(key,clock+3600000))).status,404);
  const recovered=await recover(grant);assert.equal(recovered.status,200);
  assert.deepEqual(await recovered.json(),share);
  const endpoint=base+"/api/v1/shares/"+share.url.split("/").pop();
  const meta=await (await fetch(endpoint)).json();assert.equal(meta.revoke,undefined);
  assert.equal(meta.mac,undefined);
  const metadataPath=join(storage,createHash("sha256").update(share.url.split("/").pop()).digest("hex"),"meta.json");
  const originalMetadata=await readFile(metadataPath);
  const changed=JSON.parse(originalMetadata);assert.equal(changed.version,2);changed.expiresAt+=1000;
  await writeFile(metadataPath,JSON.stringify(changed));
  assert.notEqual((await fetch(endpoint)).status,200);
  assert.notEqual((await fetch(endpoint+"/download")).status,200);
  assert.notEqual((await recover(grant)).status,200);
  assert.notEqual((await fetch(endpoint,{method:"DELETE",headers:{Authorization:"Bearer "+share.revocation}})).status,204);
  await writeFile(metadataPath,originalMetadata);
  assert.equal(meta.sha256,createHash("sha256").update(png).digest("hex"));
  assert.equal(meta.grant,undefined);
  assert.equal(meta.revocation,undefined);
  const download=await fetch(endpoint+"/download");assert.equal(download.status,200);assert.equal(download.headers.get("content-disposition"),"attachment; filename=Snapvere.png");assert.deepEqual(Buffer.from(await download.arrayBuffer()),png);
  const media=await fetch(endpoint+"/media",{headers:{Range:"bytes=0-7"}});assert.equal(media.status,206);assert.deepEqual(Buffer.from(await media.arrayBuffer()),png.subarray(0,8));
  assert.equal(media.headers.get("cache-control"),"no-store");
  // A replaced leaf must never serve an unrelated same-sized file.
  if(process.platform!=="win32"){
   const folder=join(storage,createHash("sha256").update(share.url.split("/").pop()).digest("hex"));
   const original=join(folder,"media"),saved=join(folder,"original"),other=join(storage,"unrelated-media");
   await writeFile(other,Buffer.alloc(png.length,23));
   await rename(original,saved);await symlink(other,original);
   assert.equal((await fetch(endpoint+"/media")).status,404);
   await rm(original);await rename(saved,original);await rm(other);
   const full=await fetch(endpoint+"/media");assert.deepEqual(Buffer.from(await full.arrayBuffer()),png);
  }
  // A regular same-size replacement must not leak even via a range request.
  const mediaPath=join(storage,createHash("sha256").update(share.url.split("/").pop()).digest("hex"),"media");
  await writeFile(mediaPath,Buffer.alloc(png.length,23));
  assert.equal((await fetch(endpoint+"/media")).status,404);
  assert.equal((await fetch(endpoint+"/download")).status,404);
  assert.equal((await fetch(endpoint+"/media",{headers:{Range:"bytes=0-7"}})).status,404);
  await writeFile(mediaPath,png);
  assert.deepEqual(Buffer.from(await (await fetch(endpoint+"/media")).arrayBuffer()),png);
  const cors=await fetch(endpoint,{method:"OPTIONS",headers:{Origin:"http://tauri.localhost","Access-Control-Request-Method":"DELETE","Access-Control-Request-Headers":"authorization"}});
  assert.equal(cors.status,204);assert.equal(cors.headers.get("access-control-allow-methods"),"DELETE");
  const denied=await fetch(endpoint,{method:"OPTIONS",headers:{Origin:"https://other.invalid","Access-Control-Request-Method":"DELETE"}});
  assert.equal(denied.status,404);assert.equal(denied.headers.get("access-control-allow-origin"),null);
  assert.equal((await fetch(endpoint,{method:"DELETE",headers:{Authorization:"Bearer invalid"}})).status,404);
  const shareFolder=join(storage,createHash("sha256").update(share.url.split("/").pop()).digest("hex"));
  const unexpected=join(shareFolder,"unrecognized");
  await writeFile(unexpected,"preserve");
  assert.notEqual((await fetch(endpoint,{method:"DELETE",headers:{Authorization:"Bearer "+share.revocation}})).status,204);
  assert.equal(await readFile(unexpected,"utf8"),"preserve");
  await rm(unexpected);
  assert.equal((await fetch(endpoint,{method:"DELETE",headers:{Authorization:"Bearer "+share.revocation}})).status,204);
  assert.equal((await fetch(endpoint)).status,404);
  assert.equal((await recover(grant)).status,404);
  const second=await (await upload(createGrant(key,clock+3600000))).json();
  const malformed=join(storage,"f".repeat(64));
  await mkdir(malformed);await writeFile(join(malformed,"media"),"preserve");
  const unrelated=join(storage,"unrelated.txt");await writeFile(unrelated,"keep");
  assert.deepEqual(await purgeExpired(storage,clock,key),{removed:0,preserved:1});
  clock+=3600001;assert.equal((await fetch(base+"/api/v1/shares/"+second.url.split("/").pop())).status,404);
  assert.equal((await recover(grant)).status,401);
  assert.deepEqual(await purgeExpired(storage,clock,key),{removed:1,preserved:1});
  assert.equal(await readFile(join(malformed,"media"),"utf8"),"preserve");
  assert.equal(await readFile(unrelated,"utf8"),"keep");
  assert.equal((await stat(malformed)).isDirectory(),true);
 }finally{server.closeAllConnections();await new Promise(r=>server.close(r));await rm(storage,{recursive:true,force:true});}
});

test("storage quota rejects uploads without spending the code or changing existing files",async()=>{
 const storage=await mkdtemp(join(tmpdir(),"snapvere-quota-")),key="test-only-secret-12345678901234567890";const clock=1700000000000;
 const filler=join(storage,"existing");await writeFile(filler,Buffer.alloc(4096,7));
 const server=await createShareServer({legacyUploads:true,storage,key,now:()=>clock,quotaBytes:8192});
 await new Promise(r=>server.listen(0,"127.0.0.1",r));
 const endpoint="http://127.0.0.1:"+server.address().port+"/api/v1/shares";
 const body=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR1sAAAAASUVORK5CYII=","base64"),grant=createGrant(key,clock+3600000);
 const upload=()=>fetch(endpoint,{method:"POST",headers:{Authorization:"Bearer "+grant,"Content-Type":"image/png","X-Share-TTL":"3600"},body});
 try{
  assert.equal((await upload()).status,507);
  assert.deepEqual(await readFile(filler),Buffer.alloc(4096,7));
  await rm(filler);
  const accepted=await upload();assert.equal(accepted.status,201);
  const receipt=await accepted.json();
  assert.match(receipt.url,/^https:\/\/snpv\.re\//);
  const media=endpoint+"/"+receipt.url.split("/").pop()+"/media";
  await writeFile(filler,Buffer.alloc(4096,7));
  const denied=await fetch(media);
  assert.equal(denied.status,507);
  assert.equal(denied.headers.get("content-disposition"),null);
  assert.deepEqual(await readFile(filler),Buffer.alloc(4096,7));
  await rm(filler);
  const allowed=await fetch(media);
  assert.equal(allowed.status,200);
  assert.deepEqual(Buffer.from(await allowed.arrayBuffer()),body);
 }finally{server.closeAllConnections();await new Promise(r=>server.close(r));await rm(storage,{recursive:true,force:true});}
});

test("public short links validate, preview, authenticate and revoke without redirecting",async()=>{
 const storage=await mkdtemp(join(tmpdir(),"snapvere-short-")),key="test-only-secret-12345678901234567890";let clock=1700000000000;
 const server=await createShareServer({legacyUploads:true,storage,key,now:()=>clock});
 await new Promise(r=>server.listen(0,"127.0.0.1",r));
 const base="http://127.0.0.1:"+server.address().port,api=base+"/api/v1/links";
 const post=(url,options={})=>fetch(api,{method:"POST",headers:{Origin:"https://snpv.re","Content-Type":"application/json"},body:JSON.stringify({url,...options})});
 try{
  for(const url of ["javascript:alert(1)","https://user@github.com","http://127.0.0.1","https://foo.local","https://github.com\\@evil.org"])assert.equal((await post(url)).status,400);
  for(const ttl of [0,null,"3600",86401])assert.equal((await post("https://github.com/",{ttl})).status,400);
  const response=await post("https://github.com/bren-wp/Snapvere?x=1#readme",{ttl:3600});assert.equal(response.status,201);
  const receipt=await response.json(),id=receipt.url.split("/").pop();
  assert.equal(id.length,22);assert.equal(receipt.revocation.length,43);
  assert.equal(receipt.expiresAt,clock+3600000);
  const endpoint=api+"/"+id,path=join(storage,"short-"+createHash("sha256").update(id).digest("hex"));
  assert.deepEqual(await (await fetch(endpoint)).json(),{destination:"https://github.com/bren-wp/Snapvere?x=1#readme",expiresAt:receipt.expiresAt});
  const preview=await fetch(base+"/l/"+id,{redirect:"manual"});assert.equal(preview.status,200);assert.equal(preview.headers.get("location"),null);
  const record=await readFile(path,"utf8");await writeFile(path,record.replace("github.com","example.com"));
  assert.notEqual((await fetch(endpoint)).status,200);await writeFile(path,record);
  assert.equal((await fetch(endpoint,{method:"DELETE",headers:{Authorization:"Bearer invalid"}})).status,404);
  assert.equal((await fetch(endpoint,{method:"DELETE",headers:{Authorization:"Bearer "+receipt.revocation}})).status,204);
  assert.equal((await fetch(endpoint)).status,404);
  const legacy="L".repeat(43),legacySecret="R".repeat(43),legacyId=createHash("sha256").update(legacy).digest("hex"),legacyRevoke=createHash("sha256").update(legacySecret).digest("hex");
  const legacyUrl="https://github.com/",legacyExpiry=clock+86400000;
  const legacyMAC=createHmac("sha256",key).update("snapvere-short-v1:"+legacyId+":"+JSON.stringify([legacyUrl,legacyExpiry,legacyRevoke])).digest("hex");
  await writeFile(join(storage,"short-"+legacyId),JSON.stringify({url:legacyUrl,expiresAt:legacyExpiry,revoke:legacyRevoke,mac:legacyMAC}),{mode:0o600});
  assert.equal((await fetch(base+"/l/"+legacy)).status,200);
  assert.deepEqual(await (await fetch(api+"/"+legacy)).json(),{destination:legacyUrl,expiresAt:legacyExpiry});
  assert.equal((await fetch(api+"/"+legacy,{method:"DELETE",headers:{Authorization:"Bearer "+legacySecret}})).status,204);
  const second=await (await post("https://example.com/path")).json();
  clock+=86400001;
  assert.equal((await fetch(api+"/"+second.url.split("/").pop())).status,404);
 }finally{server.closeAllConnections();await new Promise(r=>server.close(r));await rm(storage,{recursive:true,force:true});}
});

test("issuance budget survives restart and refuses a tampered ledger",async()=>{
 const storage=await mkdtemp(join(tmpdir(),"snapvere-rate-")),key="test-only-secret-12345678901234567890";let clock=1700000000000,server,base;
 const start=async()=>{
  server=await createShareServer({legacyUploads:true,storage,key,now:()=>clock});
  await new Promise(r=>server.listen(0,"127.0.0.1",r));
  base="http://127.0.0.1:"+server.address().port;
 };
 const stop=async()=>{if(server){server.closeAllConnections();await new Promise(r=>server.close(r));server=null;}};
 const grant=()=>fetch(base+"/api/v1/shares/grant",{method:"POST",headers:{Origin:"http://tauri.localhost"}});
 try{
  await start();
  for(let i=0;i<4;i++)assert.equal((await grant()).status,201);
  await stop();await start();
  assert.equal((await grant()).status,429);
  clock+=3600000;
  assert.equal((await grant()).status,201);
  const ledger=join(storage,"rate-v1.json"),raw=await readFile(ledger,"utf8");
  await writeFile(ledger,raw.replace('"total":1','"total":0'));
  assert.equal((await grant()).status,500);
  await writeFile(ledger,raw);
  assert.equal((await grant()).status,201);
 }finally{await stop();await rm(storage,{recursive:true,force:true});}
});

test("resumable sharing survives restart, rejects replay conflicts and recovers publication",async()=>{
 const storage=await mkdtemp(join(tmpdir(),"snapvere-resume-")),key="test-only-secret-12345678901234567890";const clock=1700000000000;
 let server,base;
 const start=async()=>{server=await createShareServer({legacyUploads:true,storage,key,now:()=>clock});await new Promise(r=>server.listen(0,"127.0.0.1",r));base="http://127.0.0.1:"+server.address().port+"/api/v1/shares";};
 const stop=async()=>{if(server){server.closeAllConnections();await new Promise(r=>server.close(r));server=null;}};
 const grant=createGrant(key,clock+3600000);
 const png=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR1sAAAAASUVORK5CYII=","base64"),payload=Buffer.concat([png,Buffer.alloc(17*1024*1024,7)]);
 const spec={"X-Share-Type":"image/png","X-Share-Size":String(payload.length),"X-Share-TTL":"3600","X-Share-SHA256":createHash("sha256").update(payload).digest("hex")};
 const request=(action,headers={},body,code=grant)=>fetch(base+"/resume/"+action,{method:"POST",headers:{Authorization:"Bearer "+code,...headers},body});
 const chunk=(offset,bytes)=>request("chunk",{"Content-Type":"application/octet-stream","X-Share-Offset":String(offset)},bytes);
 try{
  await start();
  assert.equal((await request("begin",spec)).status,200);
  assert.equal((await fetch(base,{method:"POST",headers:{Authorization:"Bearer "+grant,"Content-Type":"image/png","X-Share-TTL":"3600"},body:png})).status,409);
  assert.equal((await request("finish")).status,409);
  assert.equal((await chunk(262144,payload.subarray(262144,524288))).status,409);
  assert.equal((await chunk(0,payload.subarray(0,262144))).status,200);
  await stop();
  const staging=join(storage,"resume-"+createHash("sha256").update(grant).digest("hex"),"staged-chunk-0001");
  await writeFile(staging,payload.subarray(262144,524288),{mode:0o600});
  await start();
  assert.equal((await (await request("status")).json()).offset,262144);
  assert.equal((await chunk(262144,Buffer.alloc(262144))).status,409);
  assert.deepEqual(await readFile(staging),payload.subarray(262144,524288));
  assert.equal((await request("begin",{...spec,"X-Share-TTL":"86400"})).status,409);
  assert.equal((await chunk(0,Buffer.alloc(262144))).status,409);
  assert.equal((await chunk(0,payload.subarray(0,262144))).status,200);
  assert.equal((await chunk(262144,payload.subarray(262144,524288))).status,200);
  await assert.rejects(stat(staging),{code:"ENOENT"});
  for(let offset=524288;offset<payload.length;offset+=262144){
   assert.equal((await chunk(offset,payload.subarray(offset,offset+262144))).status,200);
  }
  const finish=await request("finish");assert.equal(finish.status,201);
  const receipt=await finish.json(),id=receipt.url.split("/").pop();
  const recovered=await fetch(base+"/recover",{method:"POST",headers:{Authorization:"Bearer "+grant}});
  assert.deepEqual(await recovered.json(),receipt);
  const received=await fetch(base+"/"+id+"/media");
  assert.equal(received.status,200);
  assert.equal(Number(received.headers.get("content-length")),payload.length);
  assert.deepEqual(Buffer.from(await received.arrayBuffer()),payload);
  const ranged=await fetch(base+"/"+id+"/media",{headers:{Range:"bytes=65535-262145"}});
  assert.equal(ranged.status,206);
  assert.equal(ranged.headers.get("content-range"),"bytes 65535-262145/"+payload.length);
  assert.deepEqual(Buffer.from(await ranged.arrayBuffer()),payload.subarray(65535,262146));
  if(process.platform!=="win32")assert.equal((await readdir(storage)).some(name=>name.startsWith("download-")),false);
  assert.equal((await request("finish")).status,409);
  // Model the exact post-journal/pre-rename state using the committed receipt.
  const grantHash=createHash("sha256").update(grant).digest("hex");
  const published=join(storage,createHash("sha256").update(id).digest("hex"));
  const prepared=join(storage,"publication-"+grantHash);
  await stop();await rename(published,prepared);
  await start();
  assert.equal((await (await request("status")).json()).offset,payload.length);
  const marker=join(storage,"used",grantHash,"publication.json");
  const journal=await readFile(marker);
  const altered=JSON.parse(journal);altered.meta.expiresAt++;
  await writeFile(marker,JSON.stringify(altered));
  assert.equal((await request("finish")).status,409);
  await writeFile(marker,journal);
  const media=join(prepared,"media");
  const corrupt=Buffer.from(payload);corrupt[corrupt.length-1]^=1;
  await writeFile(media,corrupt);
  assert.equal((await request("finish")).status,409);
  assert.deepEqual(await readFile(media),corrupt);
  await writeFile(media,payload);
  const retried=await request("finish");assert.equal(retried.status,201);
  assert.deepEqual(await retried.json(),receipt);
  assert.equal((await fetch(base+"/"+id,{method:"DELETE",headers:{Authorization:"Bearer "+receipt.revocation}})).status,204);
  assert.equal((await request("finish")).status,409);
  const another=createGrant(key,clock+3600000);
  assert.equal((await request("begin",spec,undefined,another)).status,200);
  assert.equal((await request("abort",{},undefined,another)).status,204);
  await stop();await start();
  assert.equal((await request("abort",{},undefined,another)).status,204);
  assert.equal((await request("begin",spec,undefined,another)).status,409);
 }finally{await stop();await rm(storage,{recursive:true,force:true});}
});

test("offline retention removes only authenticated expired checkpoints and short links",async()=>{
 const storage=await mkdtemp(join(tmpdir(),"snapvere-retention-")),key="test-only-secret-12345678901234567890";let clock=1700000000000;
 const server=await createShareServer({legacyUploads:true,storage,key,now:()=>clock});
 await new Promise(r=>server.listen(0,"127.0.0.1",r));
 const base="http://127.0.0.1:"+server.address().port;
 const short=async()=>await (await fetch(base+"/api/v1/links",{method:"POST",headers:{Origin:"https://snpv.re","Content-Type":"application/json"},body:JSON.stringify({url:"https://github.com/"})})).json();
 const begin=async grant=>fetch(base+"/api/v1/shares/resume/begin",{method:"POST",headers:{Authorization:"Bearer "+grant,"X-Share-Type":"image/png","X-Share-Size":"8","X-Share-TTL":"3600","X-Share-SHA256":"a".repeat(64)}});
 let stopped=false;
 try{
  const first=await short(),second=await short();
  const linkPath=receipt=>join(storage,"short-"+createHash("sha256").update(receipt.url.split("/").pop()).digest("hex"));
  const firstPath=linkPath(first),secondPath=linkPath(second);
  const old=createGrant(key,clock+3600000),fresh=createGrant(key,clock+3600000);
  assert.equal((await begin(old)).status,200);assert.equal((await begin(fresh)).status,200);
  const transferPath=grant=>join(storage,"resume-"+createHash("sha256").update(grant).digest("hex"));
  await writeFile(secondPath,(await readFile(secondPath,"utf8")).replace("github.com","example.com"));
  await writeFile(join(transferPath(fresh),"unexpected"),"keep");
  server.closeAllConnections();await new Promise(r=>server.close(r));stopped=true;
  const before=await purgeExpiredAuxiliary(storage,key,clock);
  assert.equal(before.transfers.removed,0);assert.equal(before.links.removed,0);
  const after=await purgeExpiredAuxiliary(storage,key,clock+86400001);
  assert.deepEqual(after,{transfers:{removed:1,preserved:1},links:{removed:1,preserved:1}});
  await assert.rejects(stat(firstPath),{code:"ENOENT"});
  await assert.rejects(stat(transferPath(old)),{code:"ENOENT"});
  assert.equal(await readFile(join(transferPath(fresh),"unexpected"),"utf8"),"keep");
  assert.ok((await stat(secondPath)).isFile());
 }finally{if(!stopped){server.closeAllConnections();await new Promise(r=>server.close(r));}await rm(storage,{recursive:true,force:true});}
});

test("production direct mode never creates new hosted media",async()=>{
 const storage=await mkdtemp(join(tmpdir(),"snapvere-direct-")),key="test-only-secret-12345678901234567890";
 const server=await createShareServer({storage,key});
 try{
  await new Promise(r=>server.listen(0,"127.0.0.1",r));
  const base="http://127.0.0.1:"+server.address().port;
  assert.match(await (await fetch(base+"/direct")).text(),/Direct transfer/);
  assert.equal((await fetch(base+"/direct.mjs")).status,200);
  const before=(await readdir(storage)).sort();
  const room="a".repeat(64),offer="O".repeat(80),answer="A".repeat(80);
  const signal=(action,box,origin="https://snpv.re")=>fetch(base+"/api/v1/direct-signal",{method:"POST",headers:{Origin:origin,"Content-Type":"application/json"},body:JSON.stringify({action,room,...(box===undefined?{}:{box})})});
  assert.equal((await signal("create",offer,"https://example.com")).status,400);
  for(const origin of ["http://tauri.localhost","https://tauri.localhost","tauri://localhost"]){
   const preflight=await fetch(base+"/api/v1/direct-signal",{method:"OPTIONS",headers:{Origin:origin,"Access-Control-Request-Method":"POST","Access-Control-Request-Headers":"content-type"}});
   assert.equal(preflight.status,204);assert.equal(preflight.headers.get("access-control-allow-origin"),origin);
   assert.equal(preflight.headers.get("access-control-allow-methods"),"POST");
   assert.equal((await signal("offer",undefined,origin)).status,404);
  }
  assert.equal((await signal("offer")).status,404);
  assert.equal((await signal("create",offer,"http://tauri.localhost")).status,201);
  assert.deepEqual(await (await signal("offer")).json(),{box:offer});
  assert.deepEqual(await (await signal("poll")).json(),{box:null});
  assert.equal((await signal("answer",answer)).status,201);
  assert.deepEqual(await (await signal("poll")).json(),{box:answer});
  assert.equal((await signal("answer",answer)).status,409);
  for(const path of ["","/grant","/resume/begin","/resume/chunk","/resume/finish"]){assert.equal((await fetch(base+"/api/v1/shares"+path,{method:"POST",headers:{Origin:"http://tauri.localhost"}})).status,410);}
  assert.deepEqual((await readdir(storage)).sort(),before);
 }finally{await new Promise(r=>server.close(r));await rm(storage,{recursive:true,force:true});}
});


test("direct signaling throttles new rooms without touching disk",async()=>{
 const storage=await mkdtemp(join(tmpdir(),"snapvere-signal-rate-")),key="test-only-secret-12345678901234567890";
 const server=await createShareServer({storage,key,now:()=>600000});
 try{
  await new Promise(r=>server.listen(0,"127.0.0.1",r));
  const base="http://127.0.0.1:"+server.address().port;
  const before=(await readdir(storage)).sort();
  const issue=i=>fetch(base+"/api/v1/direct-signal",{method:"POST",headers:{Origin:"https://snpv.re","Content-Type":"application/json","X-Forwarded-For":"192.0.2."+i},body:JSON.stringify({action:"create",room:i.toString(16).padStart(64,"0"),box:"X".repeat(80)})});
  for(let i=1;i<=8;i++)assert.equal((await issue(i)).status,201);
  const denied=await issue(9);assert.equal(denied.status,429);assert.equal(denied.headers.get("retry-after"),"600");
  assert.deepEqual((await readdir(storage)).sort(),before);
 }finally{await new Promise(r=>server.close(r));await rm(storage,{recursive:true,force:true});}
});
