// Snapvere by Brendigo
// Run from the repository root with Node 22+:
// node --experimental-strip-types tools/benchmark_media_formatting.mjs
import {formatMediaSize as after} from "../apps/desktop/src/lib/mediaFormatting.ts";
import assert from "node:assert/strict";
import {performance} from "node:perf_hooks";

// Frozen pre-optimization implementation, source blob
// c37163f8bea9d5a10cf70fe1ffb020b883a1d111 (formatMediaSize only).
function before(bytes, language = "en") {
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return `${Math.floor(bytes)} B`;
  const units = ["KB", "MB", "GB", "TB"];
  const exponent = bytes >= 1024 ** 4 ? 4 : bytes >= 1024 ** 3 ? 3 : bytes >= 1024 ** 2 ? 2 : 1;
  const value = bytes / 1024 ** exponent;
  const formatted = new Intl.NumberFormat(language === "en" ? "en-GB" : language, {
    minimumFractionDigits: exponent >= 2 ? 1 : 0,
    maximumFractionDigits: exponent >= 2 ? 1 : 0,
  }).format(value);
  return `${formatted} ${units[exponent - 1]}`;
}
const locales = ["en","hr","de","es","fr","it","pt","nl","pl","cs","sk","sl"];
const samples = [0,1,1023,1024,1536,1048575,1048576,1572864,2.5*1024**3,1024**4,Number.MAX_SAFE_INTEGER,-1,NaN,Infinity];
let count=0;
for(const lang of locales) for(const n of samples){assert.equal(after(n,lang),before(n,lang));count++;}
const work=Array.from({length:24000},(_,i)=>[1024**(1+i%4)*(1+(i%997)/100),locales[Math.floor(i/4)%locales.length]]);
function measure(fn){
  let sum=0;
  const start=performance.now();
  for(const [n,l] of work)sum+=fn(n,l).length;
  return {ms:performance.now()-start,sum};
}
for(let i=0;i<2;i++){measure(before);measure(after);}
const a=[],b=[];
for(let i=0;i<5;i++){
  const pair=i%2?[measure(after),measure(before)]:[measure(before),measure(after)];
  const [x,y]=i%2?pair.reverse():pair;
  assert.equal(x.sum,y.sum);
  a.push(x.ms);b.push(y.ms);
}
const median=x=>[...x].sort((a,b)=>a-b)[2];
console.log(JSON.stringify({node:process.version,icu:process.versions.icu,parity:count,iterations:work.length,baseline:a,optimized:b,medianBefore:median(a),medianAfter:median(b),ratio:median(a)/median(b)},null,2));
