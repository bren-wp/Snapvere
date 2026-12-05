// Snapvere by Brendigo
import test from "node:test";
import assert from "node:assert/strict";
import {syncCloudCapture,listCloudMedia,downloadCloudMedia} from "../src/lib/cloudSync.ts";
test("Cloud client resumes partial native block and checks server completion", async()=>{
 const bytes=new Uint8Array(262147), hash="a".repeat(64), id="b".repeat(32);
 let offset=16,complete=false,calls=[];
 const transport=async(url,options)=>{
   assert.equal(new URL(url).origin,"https://snpv.re");
   assert.equal(options.headers.Authorization,"Bearer "+"c".repeat(64));
   assert.equal(options.redirect,"error");
   const action=new URL(url).searchParams.get("action");calls.push(action);
   if(action==="sync_chunk"){assert.equal(Number(options.headers["X-Sync-Offset"]),offset);offset+=options.body.byteLength;}
   if(action==="sync_finish")complete=true;
   return new Response(JSON.stringify({id,offset,complete,sha256:hash}),{headers:{"Content-Type":"application/json"}});
 };
 const progress=[];
 assert.equal(await syncCloudCapture("c".repeat(64),{name:"capture.png",size:bytes.length,sha256:hash,read:async start=>bytes.slice(start,start+262144).buffer},new AbortController().signal,value=>progress.push(value),transport),id);
 assert.deepEqual(calls,["sync_begin","sync_chunk","sync_chunk","sync_finish"]);
 assert.deepEqual(progress,[16,262144,262147]);
});
test("Cloud client rejects dishonest completed response",async()=>{
 const source={name:"capture.png",size:10,sha256:"a".repeat(64),read:async()=>new ArrayBuffer(10)};
 await assert.rejects(syncCloudCapture("c".repeat(64),source,new AbortController().signal,()=>{},async()=>new Response(JSON.stringify({id:"b".repeat(32),offset:1,complete:true,sha256:source.sha256}),{headers:{"Content-Type":"application/json"}})),/Invalid Cloud status/);
});

test("Cloud download streams bounded native blocks and rejects incomplete content",async()=>{
 const bytes=new Uint8Array(150000),file={id:"a".repeat(32),name:"capture.png",size:bytes.length,sha256:"b".repeat(64),format:"png"};
 const token="c".repeat(64),signal=new AbortController().signal;
 const catalog=await listCloudMedia(token,signal,async()=>new Response(JSON.stringify({files:[{...file,mime:"image/png"}]}),{headers:{"Content-Type":"application/json"}}));
 assert.deepEqual(catalog,[file]);
 const offsets=[];
 await downloadCloudMedia(token,file,signal,async(offset,block)=>{assert.ok(block.length<=65536);offsets.push(offset);},()=>{},async()=>new Response(bytes,{headers:{"Content-Length":String(bytes.length)}}));
 assert.deepEqual(offsets,[0,65536,131072]);
 await assert.rejects(downloadCloudMedia(token,file,signal,async()=>{},()=>{},async()=>new Response(bytes.subarray(0,10),{headers:{"Content-Length":String(bytes.length)}})),/Incomplete/);
});

import {cloudAccountChange,cloudAccountId,cloudAccountStatus,cloudSessionStatus,CloudSessionUnauthorized,cloudAccountProfile,cloudLinkChange,newCloudSecret,validCloudSecret,cloudEmailLogin,cloudEmailMfa,validMfaCode,validCloudPassword,cloudRegistrationPolicy,cloudRegistrationStart,cloudRegistrationFinish,validRegistrationPassword,cloudEmailResetRequest,cloudEmailResetFinish,cloudEmailResetMfa,cloudSecurityChange,updateCloudDisplayName,validCloudDisplayName,startCloudEmailChange,finishCloudEmailChange,changeCloudPassword} from "../src/lib/cloudAccount.ts";
test("Desktop account requests use fixed HTTPS origin and no persistent credentials",async()=>{
 const signal=new AbortController().signal;
 const token=newCloudSecret();assert.ok(validCloudSecret(token));assert.notEqual(token,newCloudSecret());
 const calls=[];
 const transport=async(url,options)=>{
  assert.equal(new URL(url).origin,"https://snpv.re");assert.equal(options.method,"POST");
  assert.equal(options.credentials,"omit");assert.equal(options.redirect,"error");assert.equal(options.cache,"no-store");
  const action=new URL(url).searchParams.get("action");calls.push(action);
  if(action==="identity_login"||action==="device_login")assert.equal(options.headers.Authorization,undefined);
  else assert.equal(options.headers.Authorization,"Bearer "+token);
  return new Response(JSON.stringify({updated:true,sent:true,verified:true}),{headers:{"Content-Type":"application/json"}});
 };
 await cloudAccountChange("identity_login","",{account:"a".repeat(32),email:"test@example.invalid",password:"test password",token},signal,transport);
 await cloudAccountChange("device_login","",{account:"a".repeat(32),email:"test@example.invalid",password:"test password",token:newCloudSecret()},signal,transport);
 await cloudAccountChange("session_logout",token,{},signal,transport);
 await cloudAccountChange("activate",token,{token:newCloudSecret()},signal,transport);
 await cloudAccountChange("recovery_setup",token,{code:newCloudSecret()},signal,transport);
 await cloudAccountChange("identity_enroll",token,{email:"test@example.invalid",password:"test password",recovery:newCloudSecret()},signal,transport);
 await cloudAccountChange("identity_verify",token,{code:newCloudSecret()},signal,transport);
 assert.deepEqual(calls,["identity_login","device_login","session_logout","activate","recovery_setup","identity_enroll","identity_verify"]);
 await assert.rejects(cloudAccountChange("identity_login",token,{},signal,transport),/authorization/);
 await assert.rejects(cloudAccountChange("identity_verify",token,{},signal,async()=>new Response('{"verified":false}',{headers:{"Content-Type":"application/json"}})),/not confirmed/);
});

test("Hosted media links are fixed-origin capabilities and revocation is confirmed",async()=>{
 const token="a".repeat(64),id="b".repeat(32),signal=new AbortController().signal;
 const url="https://snpv.re/cloud/shared.php#"+"c".repeat(64);
 const transport=async(target,options)=>{
   assert.equal(new URL(target).origin,"https://snpv.re");assert.equal(new URL(target).searchParams.get("id"),id);
   assert.equal(options.headers.Authorization,"Bearer "+token);
   return new Response(JSON.stringify(options.method==="POST"?{url,expires:123456}:{revoked:true}),{headers:{"Content-Type":"application/json"}});
 };
 assert.equal(await cloudLinkChange(token,id,true,signal,transport),url);
 assert.equal(await cloudLinkChange(token,id,false,signal,transport),null);
 await assert.rejects(cloudLinkChange(token,id,true,signal,async()=>new Response(JSON.stringify({url:"https://other.invalid/#"+"c".repeat(64),expires:123}),{headers:{"Content-Type":"application/json"}})),/Invalid shared link/);
});

test("Account identifier is read from authenticated account status",async()=>{
 const token="a".repeat(64),id="b".repeat(32),signal=new AbortController().signal;
 const transport=async(url,options)=>{
   assert.equal(new URL(url).searchParams.get("action"),"account");
   assert.equal(options.headers.Authorization,"Bearer "+token);
   return new Response(JSON.stringify({account:id,deviceSession:false}),{headers:{"Content-Type":"application/json"}});
 };
 assert.equal(await cloudAccountId(token,signal,transport),id);
 await assert.rejects(cloudAccountId(token,signal,async()=>new Response('{"account":"invalid"}',{headers:{"Content-Type":"application/json"}})),/Invalid account identity/);
});

import {CLOUD_SESSION_KEY,CLOUD_SESSION_RETIRED_KEY,rememberCloudSession,unlockCloudSession,forgetCloudSession,forgetSavedCloudSession,readCloudWrapped} from "../src/lib/cloudSessionMemory.ts";
test("Cloud device memory persists only a protected blob and refuses primary credentials",async()=>{
 const map=new Map(),store={getItem:key=>map.get(key)??null,setItem:(key,value)=>map.set(key,value),removeItem:key=>map.delete(key)};
 const secret="a".repeat(64),blob="B".repeat(128),signal=new AbortController().signal;
 await assert.rejects(rememberCloudSession(store,secret,false,async()=>blob,signal),/Device session/);
 await assert.rejects(rememberCloudSession(store,secret,true,async()=>secret,signal),/invalid/);
 assert.equal(map.size,0);
 await rememberCloudSession(store,secret,true,async value=>{assert.equal(value,secret);return blob;},signal);
 assert.equal(map.get(CLOUD_SESSION_KEY),blob);
 assert.equal(await unlockCloudSession(store,async value=>{assert.equal(value,blob);return secret;},signal),secret);
 await assert.rejects(unlockCloudSession(store,async()=>{forgetCloudSession(store);return secret;},signal),/changed/);
 assert.equal(map.size,0);
});

test("Password recovery is a fixed-origin public POST and requires exact confirmation",async()=>{
 const signal=new AbortController().signal;
 const base={account:"a".repeat(32),email:"customer@example.invalid"};
 const transport=async(url,options)=>{
   assert.equal(new URL(url).origin,"https://snpv.re");assert.equal(options.method,"POST");
   assert.equal(options.headers.Authorization,undefined);assert.equal(options.redirect,"error");
   const action=new URL(url).searchParams.get("action");
   assert.deepEqual(JSON.parse(options.body),action==="password_reset_request"?base:{...base,code:"b".repeat(64),password:"test password",token:"c".repeat(64)});
   return new Response(JSON.stringify(action==="password_reset_request"?{sent:true}:{updated:true}),{headers:{"Content-Type":"application/json"}});
 };
 await cloudAccountChange("password_reset_request","",base,signal,transport);
 await cloudAccountChange("password_reset_finish","",{...base,code:"b".repeat(64),password:"test password",token:"c".repeat(64)},signal,transport);
 await assert.rejects(cloudAccountChange("password_reset_request","a".repeat(64),base,signal,transport),/authorization/);
 await assert.rejects(cloudAccountChange("password_reset_finish","",base,signal,async()=>new Response('{"updated":false}',{headers:{"Content-Type":"application/json"}})),/not confirmed/);
});

test("Registration uses bounded fixed-origin public requests and confirmed success",async()=>{
 const signal=new AbortController().signal;
 const base={account:"a".repeat(32),email:"new@example.invalid"};
 const transport=async(url,options)=>{
   assert.equal(new URL(url).origin,"https://snpv.re");assert.equal(options.method,"POST");
   assert.equal(options.headers.Authorization,undefined);assert.equal(options.redirect,"error");
   const action=new URL(url).searchParams.get("action");
   assert.deepEqual(JSON.parse(options.body),action==="registration_start"?base:{...base,code:"b".repeat(64),password:"test password",token:"c".repeat(64)});
   return new Response(JSON.stringify(action==="registration_start"?{sent:true}:{updated:true}),{headers:{"Content-Type":"application/json"}});
 };
 await cloudAccountChange("registration_start","",base,signal,transport);
 await cloudAccountChange("registration_finish","",{...base,code:"b".repeat(64),password:"test password",token:"c".repeat(64)},signal,transport);
 await assert.rejects(cloudAccountChange("registration_start","a".repeat(64),base,signal,transport),/authorization/);
});

import {readCloudCopyPlan,saveCloudCopyPlan,forgetCloudCopyPlan} from "../src/lib/cloudCopyPlan.ts";
test("Cloud copy selection is account-scoped, bounded and contains no credentials or paths",()=>{
 const data=new Map(),store={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
 const a="a".repeat(32),b="b".repeat(32),id="12345678-1234-4234-8234-123456789abc";
 saveCloudCopyPlan(store,a,[id]);
 assert.deepEqual(readCloudCopyPlan(store,a),[id]);
 assert.deepEqual(readCloudCopyPlan(store,b),[]);
 assert.throws(()=>saveCloudCopyPlan(store,a,[id,id]),/Invalid/);
 assert.throws(()=>saveCloudCopyPlan(store,a,["a".repeat(64)]),/Invalid/);
 assert.throws(()=>saveCloudCopyPlan(store,a,["/private/file.png"]),/Invalid/);
 assert.deepEqual(readCloudCopyPlan(store,a),[id]);
 forgetCloudCopyPlan(store,a);assert.deepEqual(readCloudCopyPlan(store,a),[]);
});

import {publishCloudShare} from "../src/lib/cloudShare.ts";
test("Hosted share waits for verified upload and reports stored media even when link creation fails",async()=>{
 const id="a".repeat(32),url="https://snpv.re/cloud/shared.php#"+"b".repeat(64),signal=new AbortController().signal;
 const steps=[];
 assert.equal(await publishCloudShare(async()=>{steps.push("upload");return id;},async value=>{assert.equal(value,id);steps.push("link");return url;},signal,value=>{assert.equal(value,id);steps.push("stored");}),url);
 assert.deepEqual(steps,["upload","stored","link"]);
 let called=false;
 await assert.rejects(publishCloudShare(async()=>{throw new Error("upload failed");},async()=>{called=true;return url;},signal,()=>{}),/upload failed/);
 assert.equal(called,false);
 let stored=false;
 await assert.rejects(publishCloudShare(async()=>id,async()=>null,signal,()=>{stored=true;}),/not confirmed/);
 assert.equal(stored,true);
 await assert.rejects(publishCloudShare(async()=>id,async()=>"https://other.invalid/",signal,()=>{}),/not confirmed/);
});

import {createCloudActiveSession} from "../src/lib/cloudActiveSession.ts";
test("Active device session is scoped, memory-only and invalidates outstanding leases",()=>{
 let now=1000;const session=createCloudActiveSession(()=>now),a="a".repeat(32),b="b".repeat(32),token="c".repeat(64);
 const observed=[];const unsubscribe=session.subscribe(()=>observed.push(session.snapshot()));
 assert.equal(session.snapshot(),"");
 assert.throws(()=>session.publish(a,token,false,2000),/Verified device/);
 assert.throws(()=>session.lease(a),/unavailable/);
 session.publish(a,token,true,2000);
 assert.equal(session.snapshot(),a);
 const old=session.lease(a);
 assert.equal(old.token,token);
 assert.throws(()=>session.lease(b),/unavailable/);
 session.publish(b,"d".repeat(64),true,2000);
 assert.equal(old.signal.aborted,true);
 assert.throws(()=>session.lease(a),/unavailable/);
 const current=session.lease(b);
 now=2000;assert.equal(session.snapshot(),"");
 assert.throws(()=>session.lease(b),/unavailable/);assert.equal(current.signal.aborted,true);
 assert.throws(()=>session.publish(a,token,true,2000),/Verified device/);
 assert.deepEqual(observed,[a,b,""]);
 unsubscribe();
});

import {resumeCloudCapture} from "../src/lib/cloudSync.ts";
import {retryCloudOperation} from "../src/lib/cloudRetry.ts";
test("Interrupted upload resumes at the authoritative committed offset without replaying the block",async()=>{
 const token="c".repeat(64),sha256="a".repeat(64),id="b".repeat(32);
 const bytes=new Uint8Array(262147);
 const signal=new AbortController().signal;
 let offset=0,complete=false,interrupted=false;
 const calls=[],waits=[];
 const transport=async(url,options)=>{
  const action=new URL(url).searchParams.get("action");calls.push(action);
  if(action==="sync_chunk"){
   assert.equal(Number(options.headers["X-Sync-Offset"]),offset);
   offset+=options.body.byteLength;
   if(!interrupted){interrupted=true;throw new TypeError("response lost");}
  }
  if(action==="sync_finish")complete=true;
  return new Response(JSON.stringify({id,offset,complete,sha256}),{headers:{"Content-Type":"application/json"}});
 };
 assert.equal(await resumeCloudCapture(token,{name:"capture.png",size:bytes.length,sha256,read:async start=>bytes.slice(start,start+262144).buffer},signal,()=>{},transport,async ms=>{waits.push(ms);}),id);
 assert.deepEqual(calls,["sync_begin","sync_chunk","sync_begin","sync_chunk","sync_finish"]);
 assert.deepEqual(waits,[1000]);
});
test("Cloud retries are bounded, abortable, and do not retry permanent integrity errors",async()=>{
 const controller=new AbortController();let calls=0;const delays=[];
 await assert.rejects(retryCloudOperation(async()=>{calls++;throw new Error("transient");},()=>true,controller.signal,async ms=>{delays.push(ms);}),/transient/);
 assert.equal(calls,4);assert.deepEqual(delays,[1000,3000,9000]);
 calls=0;
 await assert.rejects(retryCloudOperation(async()=>{calls++;throw new Error("integrity");},()=>false,controller.signal),/integrity/);
 assert.equal(calls,1);
 calls=0;
 await assert.rejects(retryCloudOperation(async()=>{calls++;throw new Error("temporary");},()=>true,controller.signal,async()=>{controller.abort();}),{name:"AbortError"});
 assert.equal(calls,1);
});

import {readCloudBilling,refreshCloudBilling,cloudBillingLink,readDeviceBilling,deviceBillingLink} from "../src/lib/cloudBilling.ts";
test("Desktop billing uses primary account projection and strict hosted payment origin",async()=>{
 const token="c".repeat(64),account="a".repeat(32),signal=new AbortController().signal;
 const data={account,deviceSession:false,quota:8192,expires:1,uploadAllowed:false,billingAvailable:true,hasSubscription:true,billingSummary:{checkedAt:1700000000,status:"active",cancelAtPeriodEnd:false,invoice:{status:"paid",currency:"eur",amountPaid:1200,amountDue:1200,created:1700000000}}};
 const json=value=>new Response(JSON.stringify(value),{headers:{"Content-Type":"application/json"}});
 const transport=async(url,options)=>{
   assert.equal(new URL(url).origin,"https://snpv.re");assert.equal(options.headers.Authorization,"Bearer "+token);
   assert.equal(options.redirect,"error");assert.equal(options.credentials,"omit");
   const action=new URL(url).searchParams.get("action");assert.equal(options.method,action==="account"?"GET":"POST");
   return json(action==="account"?data:action==="billing_refresh"?{updated:true}:{url:"https://billing.stripe.com/p/session/fixture"});
 };
 assert.equal((await readCloudBilling(token,account,signal,transport)).summary.invoice.amountPaid,1200);
 assert.equal((await refreshCloudBilling(token,account,signal,transport)).account,account);
 assert.equal(await cloudBillingLink(token,true,signal,transport),"https://billing.stripe.com/p/session/fixture");
 await assert.rejects(readCloudBilling(token,account,signal,async()=>json({...data,deviceSession:true})),/Invalid billing account/);
 await assert.rejects(readCloudBilling(token,"b".repeat(32),signal,transport),/Invalid billing account/);
 for(const url of ["https://billing.stripe.com.evil.invalid/","https://billing.stripe.com@evil.invalid/","http://billing.stripe.com/","https://billing.stripe.com:123/","https://billing.stripe.com/\\evil"]){
   await assert.rejects(cloudBillingLink(token,true,signal,async()=>json({url})),/Invalid hosted payment URL/);
 }
});

test("Hosted Checkout preserves provider URL fragments without changing the allowed origin",async()=>{
 const url="https://checkout.stripe.com/c/pay/cs_test_fixture#fixture";
 assert.equal(await cloudBillingLink("c".repeat(64),false,new AbortController().signal,async()=>new Response(JSON.stringify({url}),{headers:{"Content-Type":"application/json"}})),url);
});

import {disconnectCloudSession,forgetMatchingCloudSession,unlockCloudSessionRecord} from "../src/lib/cloudSessionMemory.ts";
test("Offline disconnect clears local authority first and preserves another saved account",async()=>{
 const data=new Map(),store={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
 const old="A".repeat(128),other="B".repeat(128),secret="c".repeat(64),signal=new AbortController().signal;
 assert.equal(await rememberCloudSession(store,secret,true,async()=>old,signal),old);
 assert.deepEqual(await unlockCloudSessionRecord(store,async()=>secret,signal),{token:secret,wrapped:old});
 store.setItem(CLOUD_SESSION_KEY,other);
 let cleared=false;
 const outcome=await disconnectCloudSession(store,old,async()=>{assert.equal(cleared,true);throw new Error("offline");},()=>{cleared=true;});
 assert.deepEqual(outcome,{revoked:false,forgotten:false,storageFailed:false});
 assert.equal(store.getItem(CLOUD_SESSION_KEY),other);
 assert.equal(forgetMatchingCloudSession(store,null),false);
 const second=await disconnectCloudSession(store,other,async()=>{},()=>{});
 assert.deepEqual(second,{revoked:true,forgotten:true,storageFailed:false});
 assert.equal(store.getItem(CLOUD_SESSION_KEY),null);
 const broken={...store,getItem:()=>{throw new Error("storage");}};
 assert.deepEqual(await disconnectCloudSession(broken,old,async()=>{},()=>{}),{revoked:true,forgotten:false,storageFailed:true});
});

import {listCloudDevices,revokeCloudDevice} from "../src/lib/cloudDevices.ts";
test("Device dashboard validates scope, bounds, identifiers and confirmed revocation",async()=>{
 const token="c".repeat(64),signal=new AbortController().signal,id="a".repeat(32);
 const item={id,created:1700000000,expires:1702592000,current:true};
 const json=value=>new Response(JSON.stringify(value),{headers:{"Content-Type":"application/json"}});
 const transport=async(url,options)=>{
   assert.equal(new URL(url).origin,"https://snpv.re");
   assert.equal(options.headers.Authorization,"Bearer "+token);assert.equal(options.redirect,"error");
   const action=new URL(url).searchParams.get("action");
   if(action==="session_list"){assert.equal(options.method,"GET");return json({sessions:[item]});}
   assert.equal(action,"session_revoke");assert.equal(options.method,"DELETE");assert.equal(new URL(url).searchParams.get("id"),id);return json({updated:true});
 };
 assert.deepEqual(await listCloudDevices(token,true,signal,transport),[item]);
 await assert.rejects(listCloudDevices(token,false,signal,transport),/current device/);
 await assert.rejects(listCloudDevices(token,true,signal,async()=>json({sessions:[item,item]})),/Invalid device record/);
 await assert.rejects(listCloudDevices(token,true,signal,async()=>json({sessions:[{...item,expires:1}]})),/Invalid device record/);
 await assert.rejects(revokeCloudDevice(token,"../bad",signal,transport),/Invalid device authorization/);
 await assert.rejects(revokeCloudDevice(token,id,signal,async()=>json({updated:false})),/not confirmed/);
 await revokeCloudDevice(token,id,signal,transport);
});

test("Cloud account identity requires an explicit verified session type", async()=>{
 const account="a".repeat(32),token="b".repeat(64),signal=new AbortController().signal;
 const response=value=>async()=>new Response(JSON.stringify(value),{headers:{"Content-Type":"application/json"}});
 assert.deepEqual(await cloudAccountStatus(token,signal,response({account,deviceSession:true})),{account,deviceSession:true});
 assert.deepEqual(await cloudAccountStatus(token,signal,response({account,deviceSession:false})),{account,deviceSession:false});
 for(const value of [{account},{account,deviceSession:"false"},{account,deviceSession:0}]){
   await assert.rejects(cloudAccountStatus(token,signal,response(value)),/Invalid account session type/);
 }
});

test("email login and server MFA challenge never require account ID or send the password twice",async()=>{
 const email="test@example.invalid",password="correct test password",token="a".repeat(64),challenge="b".repeat(64);
 const signal=new AbortController().signal;
 const response=value=>new Response(JSON.stringify(value),{headers:{"Content-Type":"application/json"}});
 assert.deepEqual(await cloudEmailLogin(email,password,token,signal,async(url,options)=>{
   assert.ok(url.endsWith("?action=email_device_login"));
   assert.deepEqual(JSON.parse(options.body),{email,password,token});
   assert.equal(options.headers.Authorization,undefined);assert.equal(options.redirect,"error");assert.equal(options.cache,"no-store");
   return response({mfaRequired:true,challenge});
 }),{kind:"mfa",challenge});
 assert.deepEqual(await cloudEmailLogin(email,password,token,signal,async()=>response({updated:true})),{kind:"signed-in"});
 await cloudEmailMfa(email,challenge,token,"123456",signal,async(url,options)=>{
   assert.ok(url.endsWith("?action=email_device_mfa"));assert.deepEqual(JSON.parse(options.body),{email,challenge,token,mfa:"123456"});
   assert.equal(options.headers.Authorization,undefined);
   return response({updated:true});
 });
 for(const value of [{updated:true,challenge},{mfaRequired:true,challenge:"bad"},{mfaRequired:true,challenge,account:"c".repeat(32)},null,[]]){
   await assert.rejects(cloudEmailLogin(email,password,token,signal,async()=>response(value)));
 }
 await assert.rejects(cloudEmailMfa(email,challenge,token,"12345",signal,async()=>{throw new Error("Must not call transport");}),/Invalid authentication challenge/);
 await assert.rejects(cloudEmailMfa(email,challenge,token,"123456",signal,async()=>response({mfaRequired:true,challenge})),/not confirmed/);
 assert.equal(validMfaCode("a".repeat(32)),true);
 assert.equal(validCloudPassword("é".repeat(37)),false);
 assert.equal(validCloudPassword("correct test password"),true);
});

// The packaged CSP and static HTML CSP are intersected by the WebView.
// A second, narrower policy must not silently block approved HTTPS services.
test("static and Tauri connect-src admit the same exact HTTPS origins",async()=>{
 const {readFile}=await import("node:fs/promises");
 const html=await readFile(new URL("../index.html",import.meta.url),"utf8");
 const config=JSON.parse(await readFile(new URL("../src-tauri/tauri.conf.json",import.meta.url),"utf8"));
 const origins=value=>value.match(/connect-src ([^;]+)/)[1].split(/\s+/).filter(item=>item.startsWith("https:")).sort();
 assert.deepEqual(origins(html),["https://snpv.re","https://update.snapvere.com"]);
 assert.deepEqual(origins(html),origins(config.app.security.csp));
});

test("modern registration is bound to the exact server policy and opaque registration ID",async()=>{
 const email="registered@example.invalid",password="correct registration password",registration="a".repeat(32),code="b".repeat(64),token="c".repeat(64);
 const signal=new AbortController().signal;
 const policy={version:"test-policy-v1",digest:"d".repeat(64),terms:"Isolated test terms",privacy:"Isolated test privacy"};
 const response=value=>new Response(JSON.stringify(value),{headers:{"Content-Type":"application/json"}});
 assert.deepEqual(await cloudRegistrationPolicy(signal,async(url,options)=>{
   assert.ok(url.endsWith("?action=registration_policy"));assert.deepEqual(JSON.parse(options.body),{});return response(policy);
 }),policy);
 const base={email,password,policyVersion:policy.version,policyDigest:policy.digest,accepted:"yes"};
 assert.equal(await cloudRegistrationStart(email,password,policy,signal,async(url,options)=>{
   assert.ok(url.endsWith("?action=email_registration_start"));assert.deepEqual(JSON.parse(options.body),base);return response({sent:true,registration});
 }),registration);
 await cloudRegistrationFinish(email,password,policy,registration,code,token,signal,async(url,options)=>{
   assert.ok(url.endsWith("?action=email_registration_finish"));assert.deepEqual(JSON.parse(options.body),{...base,registration,code,token});
   assert.equal(options.headers.Authorization,undefined);return response({updated:true});
 });
 assert.equal(validRegistrationPassword("a".repeat(20)),false);
 assert.equal(validRegistrationPassword("abc".repeat(7)),false);
 assert.equal(validRegistrationPassword("short"),false);
 assert.equal(validRegistrationPassword(password),true);
 await assert.rejects(cloudRegistrationPolicy(signal,async()=>response({...policy,digest:"invalid"})),/Invalid registration policy/);
 await assert.rejects(cloudRegistrationStart(email,password,policy,signal,async()=>response({sent:true,registration:"invalid"})),/not confirmed/);
 await assert.rejects(cloudRegistrationFinish(email,password,policy,registration,code,code,signal,async()=>{throw new Error("Must not call transport");}),/Invalid registration proof/);
});

test("email recovery sends no account ID and requests MFA only from a verified reset response",async()=>{
 const email="reset@example.invalid",password="new test recovery password",code="a".repeat(64),token="b".repeat(64),challenge="c".repeat(64),signal=new AbortController().signal;
 const response=value=>new Response(JSON.stringify(value),{headers:{"Content-Type":"application/json"}});
 await cloudEmailResetRequest(email,signal,async(url,options)=>{
   assert.ok(url.endsWith("?action=email_password_reset_request"));assert.deepEqual(JSON.parse(options.body),{email});return response({sent:true});
 });
 assert.deepEqual(await cloudEmailResetFinish(email,code,password,token,signal,async(url,options)=>{
   assert.ok(url.endsWith("?action=email_password_reset_finish"));assert.deepEqual(JSON.parse(options.body),{email,code,password,token});return response({mfaRequired:true,challenge});
 }),{kind:"mfa",challenge});
 await cloudEmailResetMfa(email,challenge,token,"123456",signal,async(url,options)=>{
   assert.ok(url.endsWith("?action=email_password_reset_mfa"));assert.deepEqual(JSON.parse(options.body),{email,challenge,token,mfa:"123456"});return response({updated:true});
 });
 await assert.rejects(cloudEmailResetFinish(email,code,password,code,signal,async()=>response({updated:true})),/Invalid recovery proof/);
 await assert.rejects(cloudEmailResetFinish(email,code,password,token,signal,async()=>response({mfaRequired:true,challenge:"invalid"})),/Invalid recovery response/);
});


test("Verified device expiry is required and server revocation is distinguishable from network failure",async()=>{
 const token="c".repeat(64),account="a".repeat(32),signal=new AbortController().signal;
 const response=value=>async()=>new Response(JSON.stringify(value),{headers:{"Content-Type":"application/json"}});
 const sessionExpires=Math.floor(Date.now()/1000)+3600;
 assert.deepEqual(await cloudSessionStatus(token,signal,response({account,deviceSession:true,sessionExpires})),{account,deviceSession:true,expiresAt:sessionExpires*1000});
 assert.deepEqual(await cloudSessionStatus(token,signal,response({account,deviceSession:false,sessionExpires:null})),{account,deviceSession:false,expiresAt:null});
 await assert.rejects(cloudSessionStatus(token,signal,response({account,deviceSession:true})),/Invalid device session expiry/);
 await assert.rejects(cloudSessionStatus(token,signal,response({account,deviceSession:true,sessionExpires:1})),CloudSessionUnauthorized);
 await assert.rejects(cloudSessionStatus(token,signal,async()=>new Response(null,{status:401})),CloudSessionUnauthorized);
 await assert.rejects(cloudSessionStatus(token,signal,async()=>new Response(null,{status:503})),/Account unavailable/);
});

 test("Read-only account projection is account-bound, validated, and omits credential material",async()=>{
 const token="c".repeat(64),account="a".repeat(32),signal=new AbortController().signal;
 const data={account,deviceSession:true,sessionExpires:Math.floor(Date.now()/1000)+3600,email:"account@example.invalid",emailVerifiedAt:1700000000,quota:8192,used:512,uploadAllowed:true,hasSubscription:false,mfaEnabled:true,recoveryEnabled:false,consent:{version:"v1",acceptedAt:1700000000}};
 const transport=async(url,options)=>{assert.match(url,/action=account_profile$/);assert.equal(options.headers.Authorization,"Bearer "+token);return new Response(JSON.stringify(data),{headers:{"Content-Type":"application/json"}});};
 const result=await cloudAccountProfile(token,account,signal,transport);
 assert.equal(result.email,data.email);assert.equal(result.used,512);assert.deepEqual(result.consent,data.consent);assert.equal("account" in result,false);
 await assert.rejects(cloudAccountProfile(token,"b".repeat(32),signal,transport),/Invalid account profile/);
 for(const invalid of [{used:-1},{emailVerifiedAt:null},{consent:{version:"v1",acceptedAt:-1}}]){
   await assert.rejects(cloudAccountProfile(token,account,signal,async()=>new Response(JSON.stringify({...data,...invalid}),{headers:{"Content-Type":"application/json"}})),/Invalid/);
 }
});

test("Privileged device requests require fresh proof and reject malformed recovery material",async()=>{
 const token="c".repeat(64),password="correct test password",signal=new AbortController().signal;
 const codes=Array.from({length:8},(_,i)=>String(i).repeat(32));
 const response=value=>new Response(JSON.stringify(value),{headers:{"Content-Type":"application/json"}});
 const result=await cloudSecurityChange("device_mfa_begin",token,{password,recovery:"a".repeat(64)},signal,async(url,options)=>{
   assert.match(url,/action=device_mfa_begin$/);assert.equal(options.headers.Authorization,"Bearer "+token);
   assert.deepEqual(JSON.parse(options.body),{password,recovery:"a".repeat(64)});
   return response({secret:"A".repeat(32),codes});
 });
 assert.equal(result.kind,"setup");
 await assert.rejects(cloudSecurityChange("device_mfa_confirm",token,{password,code:"123456",saved:false},signal),/Invalid security proof/);
 await assert.rejects(cloudSecurityChange("device_mfa_regenerate",token,{password,mfa:"123456"},signal,async()=>response({codes:Array(8).fill("a".repeat(32))})),/Invalid recovery codes/);
 await assert.rejects(cloudSecurityChange("device_session_revoke",token,{password,mfa:"",id:"a".repeat(32),extra:"x"},signal),/Invalid security operation/);
 assert.deepEqual(await cloudSecurityChange("device_mfa_disable",token,{password,mfa:"123456"},signal,async()=>response({updated:true})),{kind:"updated"});
});

test("Linux keyring marker is never a bearer and failed OS cleanup cannot resume sign-in",async()=>{
 const data=new Map(),store={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
 const marker="secret-service-v1:"+"a".repeat(32),token="c".repeat(64),signal=new AbortController().signal;
 assert.equal(await rememberCloudSession(store,token,true,async()=>marker,signal,async()=>{}),marker);
 assert.equal(await unlockCloudSession(store,async value=>{assert.equal(value,marker);return token;},signal),token);
 const outcome=await disconnectCloudSession(store,marker,async()=>{},()=>{},async()=>{throw new Error("locked");});
 assert.equal(outcome.storageFailed,true);assert.equal(readCloudWrapped(store),null);
 assert.equal(store.getItem(CLOUD_SESSION_RETIRED_KEY),marker);
 await assert.rejects(rememberCloudSession(store,token,true,async()=>marker,signal,async()=>{}),/already exists/);
 await forgetSavedCloudSession(store,async value=>assert.equal(value,marker));
 assert.equal(data.size,0);
 const abort=new AbortController();let cleaned=false;
 await assert.rejects(rememberCloudSession(store,token,true,async()=>{abort.abort();return marker;},abort.signal,async value=>{assert.equal(value,marker);cleaned=true;}),{name:"AbortError"});
 assert.equal(cleaned,true);assert.equal(data.size,0);
});

test("Remote revocation starts even while the system vault is locked",async()=>{
 const data=new Map(),store={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
 const marker="secret-service-v1:"+"b".repeat(32);
 store.setItem(CLOUD_SESSION_KEY,marker);
 let clear=false,remote=false,release;
 const pending=disconnectCloudSession(store,marker,async()=>{assert.equal(clear,true);remote=true;},()=>{clear=true;},()=>new Promise(resolve=>{release=resolve;}));
 await Promise.resolve();
 assert.equal(clear,true);assert.equal(remote,true);assert.equal(readCloudWrapped(store),null);
 release();assert.deepEqual(await pending,{revoked:true,forgotten:true,storageFailed:false});
});

test("Device billing is explicitly scoped and requires proof, not primary credentials",async()=>{
 const token="c".repeat(64),account="a".repeat(32),signal=new AbortController().signal,proof={password:"valid test password",mfa:"123456"};
 const data={account,deviceSession:true,quota:8192,expires:0,uploadAllowed:true,billingAvailable:true,hasSubscription:false,billingSummary:null};
 const response=value=>new Response(JSON.stringify(value),{headers:{"Content-Type":"application/json"}});
 const transport=async(url,options)=>{
   assert.equal(options.headers.Authorization,"Bearer "+token);assert.equal(options.method,"POST");assert.deepEqual(JSON.parse(options.body),proof);
   return response(url.endsWith("device_billing_checkout")?{url:"https://checkout.stripe.com/c/pay/fixture"}:data);
 };
 assert.equal((await readDeviceBilling(token,account,proof,false,signal,transport)).account,account);
 assert.equal(await deviceBillingLink(token,false,proof,signal,transport),"https://checkout.stripe.com/c/pay/fixture");
 await assert.rejects(readDeviceBilling(token,account,{password:"short",mfa:""},false,signal,transport),/Invalid billing proof/);
 await assert.rejects(readDeviceBilling(token,"b".repeat(32),proof,false,signal,transport),/Invalid billing account/);
 await assert.rejects(deviceBillingLink(token,true,proof,signal,async()=>response({url:"https://example.invalid/"})),/Invalid hosted payment URL/);
});

test("Device payment launch rejects missing fresh proof and cancelled authorization",async()=>{
 const token="c".repeat(64),proof={password:"valid test password",mfa:"123456"};
 let requests=0;
 const transport=async()=>{requests++;return new Response(JSON.stringify({url:"https://checkout.stripe.com/c/pay/fixture"}),{headers:{"Content-Type":"application/json"}});};
 const cancelled=new AbortController();cancelled.abort();
 await assert.rejects(deviceBillingLink(token,false,proof,cancelled.signal,transport));
 await assert.rejects(deviceBillingLink(token,false,{password:"short",mfa:""},new AbortController().signal,transport),/Invalid billing proof/);
 assert.equal(requests,0);
 const during=new AbortController();
 await assert.rejects(deviceBillingLink(token,false,proof,during.signal,async()=>{during.abort();return transport();}));
 assert.equal(requests,1);
});

test("Display name updates are bounded, reauthenticated and reject unsafe characters",async()=>{
 const token="c".repeat(64),signal=new AbortController().signal;
 assert.ok(validCloudDisplayName("Željka Test"));assert.ok(validCloudDisplayName(""));assert.ok(validCloudDisplayName("李 小明"));
 for(const name of ["<script>","bad\nname","a".repeat(81),"a\u202eb"," trailing "])assert.equal(validCloudDisplayName(name),false);
 await updateCloudDisplayName(token,"Željka Test","valid test password","123456",signal,async(url,options)=>{
   assert.match(url,/action=device_profile_update$/);assert.equal(options.headers.Authorization,"Bearer "+token);assert.deepEqual(JSON.parse(options.body),{displayName:"Željka Test",password:"valid test password",mfa:"123456"});
   return new Response(JSON.stringify({updated:true}),{headers:{"Content-Type":"application/json"}});
 });
});

test("Email changes require two distinct mailbox proofs and never return a primary credential",async()=>{
 const token="a".repeat(64),signal=new AbortController().signal;
 const response=value=>new Response(JSON.stringify(value),{headers:{"Content-Type":"application/json"}});
 await startCloudEmailChange(token,"next@example.invalid","valid test password","123456",signal,async(url,options)=>{
   assert.match(url,/device_email_change_start$/);assert.equal(options.headers.Authorization,"Bearer "+token);
   assert.deepEqual(JSON.parse(options.body),{email:"next@example.invalid",password:"valid test password",mfa:"123456"});return response({sent:true});
 });
 const oldCode="b".repeat(64),newCode="c".repeat(64);
 await finishCloudEmailChange(token,oldCode,newCode,signal,async(url,options)=>{
   assert.match(url,/device_email_change_finish$/);assert.deepEqual(JSON.parse(options.body),{oldCode,newCode});return response({updated:true});
 });
 await assert.rejects(finishCloudEmailChange(token,oldCode,oldCode,signal),/Invalid email change proof/);
 await assert.rejects(finishCloudEmailChange(token,oldCode,newCode,signal,async()=>response({updated:true,token})),/Email change not confirmed/);
});

test("Authenticated password changes require strong new password and exact sign-in invalidation",async()=>{
 const token="a".repeat(64),signal=new AbortController().signal,password="valid current password",next="A distinct new password!",mfa="123456";
 const reply=value=>new Response(JSON.stringify(value),{headers:{"Content-Type":"application/json"}});
 let calls=0;
 const transport=async(url,options)=>{
   calls++;assert.equal(url,"https://snpv.re/cloud/api.php?action=device_password_change");
   assert.equal(options.method,"POST");assert.equal(options.headers.Authorization,"Bearer "+token);
   assert.equal(options.credentials,"omit");assert.equal(options.redirect,"error");
   assert.deepEqual(JSON.parse(options.body),{password,newPassword:next,mfa});
   return reply({updated:true,signInRequired:true});
 };
 await changeCloudPassword(token,password,next,mfa,signal,transport);
 assert.equal(calls,1);
 for(const [key,old,fresh,factor] of [["",password,next,mfa],[token,password,"short",mfa],[token,password,password,mfa],[token,password,next,"invalid"]]){
   await assert.rejects(changeCloudPassword(key,old,fresh,factor,signal,transport),/Invalid password change proof/);
 }
 assert.equal(calls,1);
 for(const value of [{updated:true},{updated:true,signInRequired:false},{updated:true,signInRequired:true,token}]){
   await assert.rejects(changeCloudPassword(token,password,next,mfa,signal,async()=>reply(value)),/Password change not confirmed/);
 }
 const aborted=new AbortController();aborted.abort();
 await assert.rejects(changeCloudPassword(token,password,next,mfa,aborted.signal,transport),{name:"AbortError"});
 assert.equal(calls,1);
});

test("saved sign-in cannot be unlocked after its retirement marker is written",async()=>{
 const data=new Map(),store={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
 const wrapped="secret-service-v1:"+"a".repeat(32);
 store.setItem(CLOUD_SESSION_KEY,wrapped);
 const signal=new AbortController().signal;
 await assert.rejects(unlockCloudSessionRecord(store,async()=>{
   store.setItem("snapvere.cloud.session.retired.v1",wrapped);
   return "c".repeat(64);
 },signal),/Protected session changed or invalid/);
});

test("cancelled Cloud catalog, upload and download never report completion",async()=>{
 const token="c".repeat(64),sha256="a".repeat(64),id="b".repeat(32);
 const cancelled=new AbortController();cancelled.abort();
 let calls=0;
 await assert.rejects(listCloudMedia(token,cancelled.signal,async()=>{calls++;throw Error("unexpected");}),{name:"AbortError"});
 assert.equal(calls,0);
 const catalog=new AbortController();
 await assert.rejects(listCloudMedia(token,catalog.signal,async()=>{
   catalog.abort();
   return new Response(JSON.stringify({files:[]}),{headers:{"Content-Type":"application/json"}});
 }),{name:"AbortError"});
 const upload=new AbortController(),progress=[];
 await assert.rejects(syncCloudCapture(token,{name:"capture.png",size:1,sha256,read:async()=>new ArrayBuffer(1)},upload.signal,v=>progress.push(v),async()=>{
   upload.abort();
   return new Response(JSON.stringify({id,offset:1,complete:true,sha256}),{headers:{"Content-Type":"application/json"}});
 }),{name:"AbortError"});
 assert.deepEqual(progress,[]);
 const download=new AbortController(),written=[];
 await assert.rejects(downloadCloudMedia(token,{id,name:"capture.png",size:1,sha256,format:"png"},download.signal,async()=>download.abort(),v=>written.push(v),async()=>new Response(new Uint8Array([1]),{headers:{"Content-Length":"1"}})),{name:"AbortError"});
 assert.deepEqual(written,[]);
});

test("Interrupted response body resumes from committed upload offset",async()=>{
 const token="c".repeat(64),sha256="a".repeat(64),id="b".repeat(32);
 const bytes=new Uint8Array(262147),signal=new AbortController().signal;
 let offset=0,complete=false,interrupted=false;
 const calls=[],waits=[],progress=[];
 const transport=async(url,options)=>{
  const action=new URL(url).searchParams.get("action");calls.push(action);
  if(action==="sync_chunk"){
   assert.equal(Number(options.headers["X-Sync-Offset"]),offset);
   offset+=options.body.byteLength;
   if(!interrupted){
    interrupted=true;
    const body=new ReadableStream({start(controller){controller.error(new TypeError("response body interrupted"));}});
    return new Response(body,{headers:{"Content-Type":"application/json"}});
   }
  }
  if(action==="sync_finish")complete=true;
  return new Response(JSON.stringify({id,offset,complete,sha256}),{headers:{"Content-Type":"application/json"}});
 };
 assert.equal(await resumeCloudCapture(token,{name:"capture.png",size:bytes.length,sha256,read:async start=>bytes.slice(start,start+262144).buffer},signal,offset=>progress.push(offset),transport,async ms=>{waits.push(ms);}),id);
 assert.deepEqual(calls,["sync_begin","sync_chunk","sync_begin","sync_chunk","sync_finish"]);
 assert.deepEqual(waits,[1000]);
 assert.deepEqual(progress,[0,262144,262147]);
});
test("Invalid Cloud status encoding is permanent, not a transport retry",async()=>{
 const token="c".repeat(64),sha256="a".repeat(64),signal=new AbortController().signal;
 let calls=0;
 await assert.rejects(resumeCloudCapture(token,{name:"capture.png",size:1,sha256,read:async()=>new ArrayBuffer(1)},signal,()=>{},async()=>{
  calls++;
  return new Response(new Uint8Array([0xff]),{headers:{"Content-Type":"application/json"}});
 },async()=>{throw Error("Unexpected retry");}),{name:"TypeError"});
 assert.equal(calls,1);
});

test("account navigation excludes the retired cloud catalog in every available locale", async () => {
  const { LANGUAGES } = await import("../src/lib/i18n.ts");
  const { cloudCenterSections, isCloudAccountSection, cloudCenterSignOut } = await import("../src/lib/cloudAuthCopy.ts");
  assert.equal(isCloudAccountSection("cloud"), false);
  for (const { code } of LANGUAGES) {
    const sections = cloudCenterSections(code);
    assert.deepEqual(sections.map(([id]) => id), ["account", "profile", "storage", "subscription", "security", "devices", "backup", "privacy"]);
    assert.ok(sections.every(([, label]) => label.length > 0));
    assert.ok(cloudCenterSignOut(code).length > 0);
  }
  assert.deepEqual(cloudCenterSections("en").map(([,label]) => label), ["Overview","Profile","Storage","Subscription","Security","Connected devices","Backup & sync","Privacy"]);
});
