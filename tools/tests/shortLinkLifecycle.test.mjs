// Snapvere by Brendigo
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";

const source=readFileSync(new URL("../../services/sharing/share.js",import.meta.url),"utf8");
const receipt=(char)=>({url:"https://snpv.re/l/"+char.repeat(22),revocation:char.repeat(43),expiresAt:Date.now()+3600000});
function fixture(){
 const elements=new Map(),history=new Map(),calls=[],answers=[];
 const element=()=>({value:"",checked:false,hidden:false,textContent:"",disabled:false,href:"",listeners:{},
  addEventListener(name,fn){this.listeners[name]=fn;},querySelector(){return this;},
  replaceChildren(){},append(){},removeAttribute(name){delete this[name];}});
 const get=id=>{if(!elements.has(id))elements.set(id,element());return elements.get(id);};
 const context=vm.createContext({URL,Date,AbortSignal,location:{pathname:"/"},window:{confirm:()=>true},confirm:()=>true,
  document:{getElementById:get,createElement:element},
  shareHistory:{read:()=>[...history.values()],remember:r=>{history.set(r.url,r);return true;},remove:url=>history.delete(url),clear:()=>{history.clear();return true;}},
  fetch:async(path,options)=>{calls.push({path,options});assert.ok(answers.length,"Unexpected request");return await answers.shift();},
  navigator:{clipboard:{writeText:async()=>{}}}
 });
 vm.runInContext(source,context);
 get("remember-links").checked=true;
 get("destination").value="example.com";
 get("short-ttl").value="3600";
 const submit=()=>get("shorten-link").listeners.submit({preventDefault(){}});
 const create=async data=>{answers.push({ok:true,status:201,json:async()=>data});await submit();};
 return {get,history,calls,answers,create,submit,context};
}

test("late revoke of A cannot remove newly created link B",async()=>{
 const f=fixture(),a=receipt("A"),b=receipt("B");await f.create(a);
 let finish;f.answers.push(new Promise(resolve=>{finish=resolve;}));
 const pending=f.get("short-revoke").listeners.click();
 assert.equal(f.calls[1].options.headers.Authorization,"Bearer "+a.revocation);
 assert.equal(f.calls[1].options.redirect,"error");
 await f.create(b);finish({ok:true,status:204});await pending;
 assert.equal(f.get("short-url").href,b.url);
 assert.equal(f.get("short-result").hidden,false);
 assert.equal(f.history.has(a.url),false);
 assert.equal(f.history.has(b.url),true);
 assert.equal(f.get("short-revoke").disabled,false);
});

test("malformed, expired or noncanonical receipts do not replace the current receipt",async()=>{
 const f=fixture(),a=receipt("A"),b=receipt("B");await f.create(a);
 for(const invalid of [{...b,url:b.url+"?x=1"},{...b,url:b.url+"#fragment"},{...b,url:b.url.replace("https://","https://user@")},{...b,expiresAt:1},{...b,expiresAt:Date.now()+605000000},{...b,revocation:42}]){
  await f.create(invalid);
  assert.equal(f.get("short-url").href,a.url);
  assert.equal(f.history.size,1);
 }
});

test("duplicate create is blocked and only HTTP 204 confirms revocation",async()=>{
 const f=fixture(),a=receipt("A");let finish;
 f.answers.push(new Promise(resolve=>{finish=resolve;}));
 const first=f.submit();await f.submit();assert.equal(f.calls.length,1);
 finish({ok:true,status:201,json:async()=>a});await first;
 f.answers.push({ok:true,status:200});
 await f.get("short-revoke").listeners.click();
 assert.equal(f.get("short-url").href,a.url);assert.equal(f.history.has(a.url),true);
 f.answers.push({ok:true,status:204});
 await f.get("short-revoke").listeners.click();
 assert.equal(f.get("short-result").hidden,true);
 assert.equal(f.get("short-url").href,undefined);assert.equal(f.history.size,0);
});
