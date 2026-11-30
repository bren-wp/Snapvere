// Snapvere by Brendigo
// Only opaque encrypted connection descriptions. No file data or disk I/O.
export const SIGNAL_TTL=600000, SIGNAL_CAPACITY=128, SIGNAL_MAX=100000;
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
