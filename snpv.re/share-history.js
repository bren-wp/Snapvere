// Snapvere — optional tab-local receipts. Never use persistent localStorage.
"use strict";
const shareHistory=(()=>{
 const key="snapvere.short.receipts.v1",max=20;
 function valid(r,now){
  if(!r||typeof r.url!=="string"||typeof r.revocation!=="string"||!Number.isSafeInteger(r.expiresAt)||r.expiresAt<=now||r.expiresAt>now+604800000||!/^[A-Za-z0-9_-]{43}$/.test(r.revocation))return false;
  try{const u=new URL(r.url);return u.origin==="https://snpv.re"&&!u.username&&!u.password&&!u.search&&!u.hash&&/^\/l\/(?:[A-Za-z0-9_-]{22}|[A-Za-z0-9_-]{43})$/.test(u.pathname)&&u.href===r.url;}catch{return false;}
 }
 function clean(rows,now=Date.now()){if(!Array.isArray(rows))return [];const seen=new Set(),out=[];for(const r of rows.slice(0,100)){if(!valid(r,now)||seen.has(r.url))continue;seen.add(r.url);out.push({url:r.url,revocation:r.revocation,expiresAt:r.expiresAt});if(out.length===max)break;}return out;}
 function read(){try{const raw=sessionStorage.getItem(key);if(!raw||raw.length>65536)return [];return clean(JSON.parse(raw));}catch{return [];}}
 function write(rows){try{sessionStorage.setItem(key,JSON.stringify(clean(rows)));return true;}catch{return false;}}
 function clear(){try{sessionStorage.removeItem(key);return true;}catch{return false;}}
 function remember(r){return write([r,...read().filter(x=>x.url!==r.url)]);}
 function remove(url){return write(read().filter(r=>r.url!==url));}
 return Object.freeze({clean,read,remember,remove,clear});
})();
