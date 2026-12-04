// Snapvere by Brendigo
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";

const source=readFileSync(new URL("../../deploy/snpv.re/cloud/cloud.js",import.meta.url),"utf8");
const bearer="a".repeat(64);

function fixture(fetch){
  const nodes=new Map();
  const el=id=>{
    if(!nodes.has(id)) nodes.set(id,{
      value:"",textContent:"",hidden:false,listeners:{},
      addEventListener(event,fn){this.listeners[event]=fn;},
      replaceChildren(){this.textContent="";},reset(){this.value="";},
    });
    return nodes.get(id);
  };
  const ctx=vm.createContext({document:{getElementById:el},fetch,Headers,URLSearchParams,AbortSignal,Option:class {}});
  vm.runInContext(source,ctx);
  const state=()=>vm.runInContext("({token,deviceSession,generation,busy})",ctx);
  function seed(device){
    vm.runInContext('token="'+bearer+'";deviceSession='+device+';generation=3',ctx);
    el("library").hidden=false;el("auth-options").hidden=true;
    el("mfa-secret").textContent="test-secret";el("media").value="test-file";
  }
  return {el,ctx,state,seed,disconnect:()=>el("disconnect").listeners.click()};
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));

test("web device logout clears authority immediately even when remote revocation fails",async()=>{
  let reject,received;
  const f=fixture((url,options)=>{
    received={url,options};
    return new Promise((_,fail)=>{reject=fail;});
  });
  f.seed(true);f.disconnect();
  assert.equal(received.url,"api.php?action=session_logout");
  assert.equal(received.options.headers.get("Authorization"),"Bearer "+bearer);
  assert.equal(received.options.credentials,"omit");
  assert.ok(received.options.signal instanceof AbortSignal);
  assert.equal(f.state().token,"");assert.equal(f.state().deviceSession,false);
  assert.equal(f.state().generation,4);
  assert.equal(f.el("library").hidden,true);assert.equal(f.el("auth-options").hidden,false);
  assert.equal(f.el("mfa-secret").textContent,"");assert.equal(f.el("media").value,"");
  reject(new Error("offline"));await tick();
  assert.equal(f.state().busy,false);
  assert.match(f.el("status").textContent,/Remote sign-out was not confirmed/);
  assert.equal(f.state().token,"");
});
test("confirmed remote logout and primary-key disconnect remain distinct",async()=>{
  let count=0;
  const f=fixture(async()=>{count++;return {ok:true};});
  f.seed(true);f.disconnect();await tick();
  assert.equal(f.el("status").textContent,"Disconnected.");
  assert.equal(count,1);
  f.seed(false);f.disconnect();await tick();
  assert.equal(count,1);
  assert.equal(f.state().token,"");assert.equal(f.state().deviceSession,false);
});
test("failed device sign-in clears the local session before revocation completes",async()=>{
  let revoke;
  const f=fixture((url)=>{
    if(url.includes("action=account"))return Promise.reject(new Error("offline"));
    assert.equal(url,"api.php?action=session_logout");
    return new Promise(resolve=>{revoke=resolve;});
  });
  const result=vm.runInContext('finishDeviceLogin("'+bearer+'")',f.ctx);
  const assertion=assert.rejects(result,/Local session cleared, but remote sign-out was not confirmed/);
  await tick();
  assert.equal(f.state().token,"");assert.equal(f.state().deviceSession,false);
  assert.equal(f.el("library").hidden,true);
  revoke({ok:false,status:503});await assertion;
});
