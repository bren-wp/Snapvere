// Snapvere by Brendigo
import test from "node:test";
import assert from "node:assert/strict";
import {auditSymbols} from "./audit_frontend_symbols.mjs";
const src="apps/desktop/src/";
test("finds unused named exports and recognizes aliased imports and reexports",()=>{
  const r=auditSymbols(new Map([
    [src+"lib/a.ts","export function old(){}; export function live(){}; export const reexported=1; export type T=string; export default 1;"],
    [src+"lib/b.ts","export {reexported as publicValue} from './a';"],
    [src+"main.tsx","import {live as run} from '@/lib/a'; run();"],
  ]));
  assert.equal(r.namedExports,3);
  assert.deepEqual(r.exportsWithoutStaticConsumer.map(v=>v.name),["old"]);
});
test("preserves uncertainty for namespace imports and nonliteral dynamic imports",()=>{
  const r=auditSymbols(new Map([
    [src+"a.ts","export function callback(){}"],
    [src+"main.tsx","import * as a from './a'; import(variable); a.callback();"],
  ]));
  assert.deepEqual(r.exportsWithoutStaticConsumer,[]);
  assert.equal(r.wildcardModules.length,1);
  assert.equal(r.dynamicModuleReferences.length,1);
});
test("reports unused IPC wrappers and distinguishes computed or escaped access",()=>{
  const r=auditSymbols(new Map([
    [src+"lib/ipc.ts","export const ipc={used:()=>1, literal:()=>2, retired:()=>3}"],
    [src+"main.tsx","import {ipc as client} from './lib/ipc'; client.used(); client['literal'](); client[name](); take(client);"],
  ]));
  assert.equal(r.ipcWrapperCount,3);
  assert.deepEqual(r.ipcWithoutDirectStaticUse,["retired"]);
  assert.equal(r.ipcReferenceEscapes.length,2);
});
