// Snapvere by Brendigo
import {BLOCK,WINDOW,MAX_SIZE,safeName,encodePair,decodePair,signalIdentity,sealPair,openPair,signalRequest} from "../../../../services/sharing/direct.mjs";

const NATIVE_BLOCK=262144;
export type DirectSource={name:string;size:number;read:(offset:number)=>Promise<ArrayBuffer>;close:()=>Promise<void>};
export type DirectEvent={phase:"waiting"|"connected"|"sending"|"complete"|"failed";sent:number;total:number};
const hex=(bytes:Uint8Array)=>Array.from(bytes,v=>v.toString(16).padStart(2,"0")).join("");
function ensure(value:unknown,message:string):asserts value{if(!value)throw new Error(message);}
async function gather(pc:RTCPeerConnection,signal:AbortSignal){
 if(pc.iceGatheringState==="complete")return;
 await new Promise<void>((resolve,reject)=>{
  const finish=(error?:Error)=>{clearTimeout(timer);pc.removeEventListener("icegatheringstatechange",change);signal.removeEventListener("abort",cancel);error?reject(error):resolve();};
  const change=()=>{if(pc.iceGatheringState==="complete")finish();};
  const cancel=()=>finish(new Error("Cancelled"));
  const timer=setTimeout(()=>finish(new Error("ICE timeout")),20000);
  pc.addEventListener("icegatheringstatechange",change);signal.addEventListener("abort",cancel,{once:true});
  if(signal.aborted)cancel();else change();
 });
}
export async function startDirectShare(source:DirectSource,stun:boolean,signal:AbortSignal,onEvent:(event:DirectEvent)=>void):Promise<string>{
 let pc:RTCPeerConnection|undefined,channel:RTCDataChannel|undefined;
 let closed=false,ready=false,pumping=false,done=false,sent=0,acked=0;
 let pollTimer:ReturnType<typeof setTimeout>|undefined,idleTimer:ReturnType<typeof setTimeout>|undefined;
 let nativeOffset=-1,nativeBytes:ArrayBuffer|undefined;
 const emit=(phase:DirectEvent["phase"])=>onEvent({phase,sent:acked,total:source.size});
 function close(phase:"complete"|"failed"){
  if(closed)return;closed=true;clearTimeout(pollTimer);clearTimeout(idleTimer);
  signal.removeEventListener("abort",cancel);channel?.close();pc?.close();nativeBytes=undefined;
  void source.close().catch(()=>{});emit(phase);
 }
 const cancel=()=>close("failed");
 const refresh=()=>{clearTimeout(idleTimer);idleTimer=setTimeout(cancel,120000);};
 function send(value:object){ensure(!closed&&channel?.readyState==="open","Peer unavailable");channel.send(JSON.stringify(value));}
 async function pump(){
  if(pumping||closed||!ready)return;pumping=true;
  try{
   while(!closed&&sent<source.size&&sent-acked<WINDOW*BLOCK){
    const base=Math.floor(sent/NATIVE_BLOCK)*NATIVE_BLOCK;
    if(base!==nativeOffset){
     signal.throwIfAborted();
     const bytes=await source.read(base);signal.throwIfAborted();
     nativeBytes=bytes;nativeOffset=base;
     ensure(nativeBytes.byteLength===Math.min(NATIVE_BLOCK,source.size-base),"Invalid native block");
    }
    ensure(!closed&&channel?.readyState==="open"&&nativeBytes,"Peer unavailable");
    const count=Math.min(BLOCK,source.size-sent),offset=sent-base;
    const block=nativeBytes.slice(offset,offset+count);
    ensure(block.byteLength===count&&channel.bufferedAmount<=WINDOW*BLOCK,"Invalid send buffer");
    sent+=count;channel.send(block);
   }
   if(!closed&&acked===source.size&&!done){done=true;send({kind:"done"});}
  }catch{cancel();}finally{pumping=false;}
 }
 try{
  ensure(Number.isSafeInteger(source.size)&&source.size>0&&source.size<=MAX_SIZE,"Invalid source size");
  const name=safeName(source.name),session=hex(crypto.getRandomValues(new Uint8Array(16)));
  signal.throwIfAborted();signal.addEventListener("abort",cancel,{once:true});
  pc=new RTCPeerConnection({iceServers:stun?[{urls:"stun:stun.l.google.com:19302"}]:[],iceTransportPolicy:"all"});
  channel=pc.createDataChannel("snapvere-direct-v1",{ordered:true});
  channel.binaryType="arraybuffer";
  channel.onopen=()=>{try{send({kind:"file",id:session,name,size:source.size});emit("connected");refresh();}catch{cancel();}};
  channel.onerror=cancel;channel.onclose=cancel;
  pc.onconnectionstatechange=()=>{if(pc?.connectionState==="failed")cancel();};
  channel.onmessage=event=>{
   if(closed)return;
   try{
    ensure(typeof event.data==="string"&&event.data.length<=1024,"Invalid peer message");
    const msg=JSON.parse(event.data);
    if(msg.kind==="ready"&&!ready&&Object.keys(msg).length===1){ready=true;refresh();emit("sending");void pump();return;}
    if(msg.kind==="ack"&&ready&&Object.keys(msg).length===2){
     ensure(msg.offset===Math.min(acked+BLOCK,source.size)&&msg.offset>acked&&msg.offset<=sent,"Invalid acknowledgement");
     acked=msg.offset;emit("sending");refresh();void pump();return;
    }
    if(msg.kind==="complete"&&done&&acked===source.size&&Object.keys(msg).length===1){close("complete");return;}
    throw new Error("Unexpected peer response");
   }catch{cancel();}
  };
  await pc.setLocalDescription(await pc.createOffer());await gather(pc,signal);
  signal.throwIfAborted();ensure(!closed&&pc.localDescription,"Cancelled");
  const secret=hex(crypto.getRandomValues(new Uint8Array(32))),identity=await signalIdentity(secret);
  const offer=encodePair({v:1,id:session,type:"offer",sdp:pc.localDescription.sdp});
  await signalRequest(identity,"create",await sealPair(identity,"offer",offer),true,signal);
  signal.throwIfAborted();ensure(!closed,"Cancelled");
  emit("waiting");
  const deadline=Date.now()+600000;
  async function poll(){
   if(closed)return;
   if(Date.now()>=deadline){cancel();return;}
   try{
    const reply=await signalRequest(identity,"poll",undefined,true,signal);
    if(closed)return;
    if(reply.box===null){pollTimer=setTimeout(()=>void poll(),2000);return;}
    ensure(typeof reply.box==="string","Invalid response");
    const pair=decodePair(await openPair(identity,"answer",reply.box),"answer",session);
    ensure(!closed&&pc,"Cancelled");
    await pc.setRemoteDescription({type:"answer",sdp:pair.sdp});refresh();
   }catch{cancel();}
  }
  void poll();
  return "https://snpv.re/direct#"+secret;
 }catch(error){cancel();throw error;}
}
