import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {readFileSync} from "node:fs";
const source=readFileSync(new URL("./share-history.js",import.meta.url),"utf8");
const store=new Map();
const api=vm.runInNewContext(source+"\nshareHistory",{URL,Date,sessionStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)}});
const entry=(i=0)=>({url:"https://snpv.re/l/"+String(i).padStart(22,"A"),revocation:"R".repeat(43),expiresAt:Date.now()+3600000});
test("receipts are validated, capped, deduplicated and removable",()=>{api.clear();for(let i=0;i<24;i++)assert.equal(api.remember(entry(i)),true);assert.equal(api.read().length,20);api.remember(entry(23));assert.equal(api.read().length,20);api.remove(entry(23).url);assert.equal(api.read().length,19);assert.equal(api.clean([{...entry(),expiresAt:1},{...entry(),url:"https://evil.example/l/abc"},{...entry(),revocation:"invalid"}]).length,0);api.clear();assert.equal(api.read().length,0);});
test("storage failure is nonfatal",()=>{const blocked=vm.runInNewContext(source+"\nshareHistory",{URL,Date,sessionStorage:{getItem(){throw Error()},setItem(){throw Error()},removeItem(){throw Error()}}});assert.equal(blocked.read().length,0);assert.equal(blocked.remember(entry()),false);assert.equal(blocked.clear(),false);});

test("receipt mutations do not overwrite history after a transient read failure",()=>{
 const data=new Map();let blocked=false;
 const storage={getItem:k=>{if(blocked)throw Error("unavailable");return data.get(k)??null;},setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};
 const history=vm.runInNewContext(source+"\nshareHistory",{URL,Date,sessionStorage:storage});
 assert.equal(history.remember(entry(1)),true);
 const before=[...data.entries()];
 blocked=true;
 assert.equal(history.remember(entry(2)),false);
 assert.equal(history.remove(entry(1).url),false);
 assert.deepEqual([...data.entries()],before);
 blocked=false;
 assert.equal(history.read()[0].url,entry(1).url);
 assert.equal(history.remember(entry(2)),true);
 assert.equal(history.read().length,2);
});
test("invalid receipts and malformed storage cannot erase saved revoke codes",()=>{
 api.clear();const receipt=entry(3);
 assert.equal(api.remember(receipt),true);
 assert.equal(api.remember({...receipt,revocation:"invalid"}),false);
 assert.equal(api.read()[0].revocation,receipt.revocation);
 const key="snapvere.short.receipts.v1";
 for(const raw of ["{broken", "{}", "x".repeat(65537)]){
  store.set(key,raw);
  assert.equal(api.remember(entry(4)),false);
  assert.equal(api.remove(receipt.url),false);
  assert.equal(store.get(key),raw);
 }
 assert.equal(api.clear(),true);
});
