// Snapvere by Brendigo
// Only opaque encrypted connection descriptions. No file data or disk I/O.
import {createHash,randomBytes} from "node:crypto";
import {isIP} from "node:net";
export const SIGNAL_TTL=600000, SIGNAL_CAPACITY=128, SIGNAL_MAX=100000;

// Fixed memory bounds: global and 256 address buckets per window.
// Hash collisions share the limit, never create additional entries.
// No raw address or rate counter is persisted.
export function createSignalAdmission(now=Date.now){
 const salt=randomBytes(32);
 const requests=new Uint16Array(256),creates=new Uint16Array(256);
 let minute=-1,epoch=-1,total=0,totalCreates=0;
 function admit(address,create=false){
  if(typeof address!=="string"||!isIP(address))return false;
  const time=now();
  if(!Number.isSafeInteger(time)||time<0)return false;
  const bucket=createHash("sha256").update(salt).update(address).digest()[0];
  const window=Math.floor(time/(create?600000:60000));
  if(create){
   if(window<epoch)return false;
   if(window!==epoch){epoch=window;creates.fill(0);totalCreates=0;}
   if(totalCreates>=128||creates[bucket]>=8)return false;
   creates[bucket]++;totalCreates++;return true;
  }
  if(window<minute)return false;
  if(window!==minute){minute=window;requests.fill(0);total=0;}
  if(total>=3000||requests[bucket]>=120)return false;
  requests[bucket]++;total++;return true;
 }
 return {admit};
}
const ROOM=/^[0-9a-f]{64}$/;
const BOX=/^[A-Za-z0-9_-]+$/;
export function createSignalStore(now=Date.now,capacity=SIGNAL_CAPACITY){
 const rooms=new Map();
 function prune(){const time=now();for(const [id,value] of rooms)if(value.expires<=time)rooms.delete(id);}
 function dispatch(data){
  prune();
  if(!data||typeof data!=="object"||Array.isArray(data)||typeof data.room!=="string"||!ROOM.test(data.room))return [400,{}];
  const {room,action,box}=data;
  const hasBox=action==="create"||action==="answer";
  if(!["create","offer","answer","poll"].includes(action)||Object.keys(data).length!==(hasBox?3:2)||
     (hasBox&&(typeof box!=="string"||box.length<40||box.length>SIGNAL_MAX||!BOX.test(box))))return [400,{}];
  const existing=rooms.get(room);
  if(action==="create"){
   if(existing)return [409,{}];
   if(rooms.size>=capacity)return [503,{}];
   rooms.set(room,{offer:box,expires:now()+SIGNAL_TTL});return [201,{}];
  }
  if(!existing)return [404,{}];
  if(action==="offer")return [200,{box:existing.offer}];
  if(action==="poll")return [200,{box:existing.answer??null}];
  if(existing.answer!==undefined)return [409,{}];
  existing.answer=box;return [201,{}];
 }
 return {dispatch,prune};
}
