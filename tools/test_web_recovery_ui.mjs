// Snapvere by Brendigo
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {readFileSync} from "node:fs";
const source=readFileSync(new URL("../deploy/snpv.re/cloud/forgot.js",import.meta.url),"utf8");
const idMap=new Map();
function make(id){return {id,value:"",checked:false,hidden:false,textContent:"",listeners:{},addEventListener(n,fn){this.listeners[n]=fn},querySelector(){return {disabled:false}},reset(){},focus(){},select(){}}}
const el=id=>{if(!idMap.has(id))idMap.set(id,make(id));return idMap.get(id)};
const calls=[],answers=[];
const context={document:{getElementById:el},crypto:{getRandomValues:a=>a.fill(21)},fetch:async(url,options)=>{calls.push({url,body:JSON.parse(options.body),options});const data=answers.shift();return {ok:true,json:async()=>data}},AbortSignal,navigator:{clipboard:{writeText:async()=>{}}}};
vm.runInNewContext(source,context);
const tick=()=>new Promise(resolve=>setImmediate(resolve));
async function submit(id){el(id).listeners.submit({preventDefault(){},currentTarget:el(id)});await tick();await tick()}
test("email reset preserves generic response, requires saved key, validates password and completes MFA",async()=>{
 el("reset-email").value="person@example.com";answers.push({sent:true});await submit("reset-request");
 assert.match(el("reset-status").textContent,/If the address/);assert.equal(calls[0].body.email,"person@example.com");assert.match(el("reset-key").value,/^[a-f0-9]{64}$/);
 el("reset-code").value="a".repeat(64);el("reset-password").value="Long secure password";el("reset-confirm").value="different";el("reset-saved").checked=true;await submit("reset-finish");assert.equal(calls.length,1);
 el("reset-confirm").value=el("reset-password").value;el("reset-saved").checked=false;await submit("reset-finish");assert.equal(calls.length,1);
 el("reset-saved").checked=true;answers.push({mfaRequired:true,challenge:"b".repeat(64)});await submit("reset-finish");assert.equal(el("reset-mfa").hidden,false);assert.equal(el("reset-password").value,"");
 el("reset-factor").value="123456";answers.push({updated:true});await submit("reset-mfa");assert.equal(calls[2].body.challenge,"b".repeat(64));assert.equal(calls[2].body.mfa,"123456");assert.equal(calls[2].body.token,calls[1].body.token);assert.equal(el("reset-key").value,"");assert.match(el("reset-status").textContent,/completed/);assert.ok(calls.every(c=>c.options.credentials==="omit"&&c.options.cache==="no-store"));
});
