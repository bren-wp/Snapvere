// Snapvere by Brendigo
// Run from the repository root with Node 22+.
import {formatMediaDate as after} from "../apps/desktop/src/lib/mediaFormatting.ts";
import assert from "node:assert/strict";
import {performance} from "node:perf_hooks";

// Frozen baseline: mediaFormatting.ts blob b769c2fb017f2a8b1f4ad512b30abfe732c2e67d.
function before(timestampMs, language = "en") {
  if (!Number.isFinite(timestampMs)) return "—";
  const date = new Date(timestampMs);
  if (!Number.isFinite(date.getTime())) return "—";
  return new Intl.DateTimeFormat(language === "en" ? "en-GB" : language, {
    day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
  }).format(date);
}
const locales = ["en","hr","de","es","fr","it","pt","nl","pl","cs","sk","sl","sv","da","nb","fi","et","lv","lt","hu","ro","bg","el","uk"];
const samples = [0,Date.UTC(2025,4,15,12,30),Date.UTC(2024,1,29,23,59),-1,NaN,Infinity,Number.MAX_VALUE];
let parity=0;
for(const locale of locales) for(const timestamp of samples){assert.equal(after(timestamp,locale),before(timestamp,locale));parity++;}
const work=Array.from({length:4000},(_,i)=>[Date.UTC(2025,0,1)+i*86401337,locales[i%locales.length]]);
function measure(fn){
  let sum=0;
  const start=performance.now();
  for(const [timestamp,locale] of work)sum+=fn(timestamp,locale).length;
  return {ms:performance.now()-start,sum};
}
measure(before);measure(after);
const a=[],b=[];
for(let i=0;i<5;i++){
  const pair=i%2?[measure(after),measure(before)]:[measure(before),measure(after)];
  const [x,y]=i%2?pair.reverse():pair;
  assert.equal(x.sum,y.sum);
  a.push(x.ms);b.push(y.ms);
}
const median=x=>[...x].sort((a,b)=>a-b)[2];
console.log(JSON.stringify({node:process.version,icu:process.versions.icu,timezone:Intl.DateTimeFormat().resolvedOptions().timeZone,parity,iterations:work.length,baseline:a,optimized:b,medianBefore:median(a),medianAfter:median(b),ratio:median(a)/median(b)},null,2));
