// Snapvere by Brendigo
// Direct WebRTC transfer: no media upload or persistent signaling.
export const BLOCK = 32768, WINDOW = 16, MAX_SIZE = 8 * 1024 ** 3, SMALL_LIMIT = 16 * 1024 ** 2;
const MAX_CODE = 65536;
const ID = /^[a-f0-9]{32}$/;
function ensure(value, message) { if (!value) throw Error(message); }
export function safeName(value) {
  ensure(typeof value === "string" && value.length > 0 && value.length <= 240, "Invalid filename");
  const name = value.replace(/[<>:"/\\|?*\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, "_").replace(/^[. ]+|[. ]+$/g, "");
  ensure(name && !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name), "Unsupported filename");
  return name;
}
export function encodePair(value) {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  ensure(bytes.length <= MAX_CODE, "Pairing code too large");
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
export function decodePair(text, role, id) {
  ensure(typeof text === "string" && text.length <= MAX_CODE * 2 && /^[A-Za-z0-9_-]+$/.test(text), "Invalid pairing code");
  const raw = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
  ensure(raw.length <= MAX_CODE, "Pairing code too large");
  const value = JSON.parse(new TextDecoder("utf-8", {fatal:true}).decode(Uint8Array.from(raw, c => c.charCodeAt(0))));
  ensure(value && Object.keys(value).length === 4 && value.v === 1 && ID.test(value.id) &&
    (!id || id === value.id) && value.type === role && typeof value.sdp === "string" &&
    value.sdp.length <= 48000 && value.sdp.startsWith("v=0") && /a=fingerprint:sha-256 /i.test(value.sdp) &&
    /m=application /i.test(value.sdp) && !/^m=(?:audio|video) /mi.test(value.sdp), "Invalid or mismatched pairing code");
  return value;
}
export function validateOffer(value, id) {
  ensure(value && Object.keys(value).length === 4 && value.kind === "file" && value.id === id &&
    Number.isSafeInteger(value.size) && value.size > 0 && value.size <= MAX_SIZE, "Invalid file offer");
  return {name:safeName(value.name),size:value.size};
}
export function nextOffset(offset, size, bytes) {
  ensure(Number.isSafeInteger(offset) && offset >= 0 && offset < size &&
    bytes === Math.min(BLOCK, size-offset), "Invalid transfer block");
  return offset+bytes;
}
const SECRET=/^[a-f0-9]{64}$/;
function hex(bytes){return Array.from(bytes,x=>x.toString(16).padStart(2,"0")).join("");}
export async function signalIdentity(secret){
  ensure(typeof secret==="string"&&SECRET.test(secret),"Invalid private link");
  const raw=Uint8Array.from(secret.match(/../g),s=>parseInt(s,16));
  const room=hex(new Uint8Array(await crypto.subtle.digest("SHA-256",raw)));
  const key=await crypto.subtle.importKey("raw",raw,{name:"AES-GCM"},false,["encrypt","decrypt"]);
  raw.fill(0);
  return {room,key};
}
export async function sealPair(identity,role,pair){
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const additionalData=new TextEncoder().encode("snapvere-direct-v1:"+identity.room+":"+role);
  const bytes=new TextEncoder().encode(pair);
  ensure(bytes.length<=70000,"Pairing code too large");
  const encrypted=new Uint8Array(await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData},identity.key,bytes));
  let raw="";for(const b of iv)raw+=String.fromCharCode(b);for(const b of encrypted)raw+=String.fromCharCode(b);
  return btoa(raw).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
}
export async function openPair(identity,role,box){
  ensure(typeof box==="string"&&box.length>=40&&box.length<=100000&&/^[A-Za-z0-9_-]+$/.test(box),"Invalid signaling data");
  const raw=Uint8Array.from(atob(box.replace(/-/g,"+").replace(/_/g,"/")),c=>c.charCodeAt(0));
  const additionalData=new TextEncoder().encode("snapvere-direct-v1:"+identity.room+":"+role);
  const plain=await crypto.subtle.decrypt({name:"AES-GCM",iv:raw.subarray(0,12),additionalData},identity.key,raw.subarray(12));
  return new TextDecoder("utf-8",{fatal:true}).decode(plain);
}
export async function signalRequest(identity,action,box,desktop=false,signal){
  const payload={room:identity.room,action};
  if(box!==undefined)payload.box=box;
  const response=await fetch(desktop?"https://snpv.re/api/v1/direct-signal":"/api/v1/direct-signal",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload),credentials:"omit",cache:"no-store",redirect:"error",referrerPolicy:"no-referrer",signal:signal?AbortSignal.any([signal,AbortSignal.timeout(10000)]):AbortSignal.timeout(10000)});
  ensure(response.ok,"Private link expired or connection service unavailable");
  ensure(response.headers.get("content-type")?.split(";",1)[0].trim()==="application/json"&&response.body,"Invalid signaling response");
  const reader=response.body.getReader(),buffer=new Uint8Array(101000);
  let length=0;
  try{
    for(;;){
      const {value,done}=await reader.read();
      if(done)break;
      ensure(value.byteLength<=buffer.length-length,"Invalid signaling response");
      buffer.set(value,length);length+=value.byteLength;
    }
  }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
  return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(buffer.subarray(0,length)));
}
function newId() { return Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2,"0")).join(""); }
async function gathering(pc) {
  if (pc.iceGatheringState === "complete") return;
  await new Promise((resolve,reject) => {
    const finish = error => {
      clearTimeout(timer);
      pc.removeEventListener("icegatheringstatechange", change);
      error ? reject(error) : resolve();
    };
    const change = () => { if(pc.iceGatheringState === "complete") finish(); };
    const timer = setTimeout(()=>finish(Error("Connection discovery timed out")),20000);
    pc.addEventListener("icegatheringstatechange",change);
    change();
  });
}
function boot() {
  const $ = id => document.getElementById(id);
  const status = text => { $("direct-status").textContent=text; };
  const show = (id, yes=true) => { $(id).hidden=!yes; };
  const report = (offset,size) => {
    $("progress").hidden=false;$("progress").max=size;$("progress").value=offset;
    status(Math.floor(offset/size*100)+"% · "+offset.toLocaleString()+" / "+size.toLocaleString()+" bytes");
  };
  let pc, channel, session, file, invitation, offered, writer, blobParts=[], objectUrl, failed=false, complete=false;
  let sent=0, acked=0, received=0, written=0, queued=0, pumping=false, ready=false, doneSent=false, receivingDone=false;
  let queue=Promise.resolve(), idleTimer, identity, linkSecret, pollTimer;
  function refresh() {
    clearTimeout(idleTimer);
    idleTimer=setTimeout(()=>fail("Transfer timed out. Create a new invitation."),120000);
  }
  function stop() {
    clearTimeout(idleTimer);clearTimeout(pollTimer);
    if(channel)channel.close();
    if(pc)pc.close();
    if(writer&&!complete)void writer.abort().catch(()=>{});
    blobParts=[];
  }
  function fail(message) {
    if(failed||complete)return;
    failed=true;status(message);stop();
    for(const id of ["offer","answer","save"])$(id).disabled=true;
  }
  function send(value) {
    ensure(!failed&&channel?.readyState==="open","Peer disconnected");
    channel.send(JSON.stringify(value));
  }
  async function pump() {
    if(pumping||!ready||failed||complete)return;
    pumping=true;
    try {
      while(!failed&&sent<file.size&&sent-acked<WINDOW*BLOCK) {
        const end=Math.min(sent+BLOCK,file.size);
        const block=await file.slice(sent,end).arrayBuffer();
        ensure(!failed&&channel.readyState==="open"&&block.byteLength===end-sent,"Source unavailable");
        ensure(channel.bufferedAmount<=WINDOW*BLOCK,"Peer buffer limit exceeded");
        sent=end;channel.send(block);
      }
      if(!failed&&acked===file.size&&!doneSent){doneSent=true;send({kind:"done"});}
    }catch{fail("Transfer interrupted. Your source file has not been changed.");}
    finally{pumping=false;}
  }
  function senderMessage(event) {
    try {
      ensure(typeof event.data==="string"&&event.data.length<=1024,"Unexpected peer message");
      const message=JSON.parse(event.data);
      if(message.kind==="ready"&&!ready&&Object.keys(message).length===1) {
        ready=true;refresh();void pump();return;
      }
      if(message.kind==="ack"&&ready&&Object.keys(message).length===2) {
        ensure(message.offset===Math.min(acked+BLOCK,file.size)&&message.offset>acked&&message.offset<=sent,"Invalid acknowledgement");
        acked=message.offset;report(acked,file.size);refresh();void pump();return;
      }
      if(message.kind==="complete"&&doneSent&&acked===file.size&&Object.keys(message).length===1) {
        complete=true;clearTimeout(idleTimer);status("Transfer complete. Recipient confirmed all bytes.");return;
      }
      throw Error("Unexpected peer message");
    }catch{fail("Invalid peer response. Transfer stopped.");}
  }
  function receiverMessage(event) {
    if(failed||complete)return;
    try {
      if(typeof event.data==="string") {
        ensure(event.data.length<=1024,"Oversized message");
        const message=JSON.parse(event.data);
        if(!offered) {
          offered=validateOffer(message,session);
          $("file-name").textContent=offered.name;
          $("file-size").textContent=offered.size.toLocaleString()+" bytes";
          show("file-details");status("Choose where to save the file before transfer begins.");
          // No transfer until the recipient explicitly chooses a destination.
          return;
        }
        ensure(ready&&!receivingDone&&message.kind==="done"&&Object.keys(message).length===1&&received===offered.size,"Invalid completion");
        receivingDone=true;
        queue=queue.then(async()=>{
          ensure(!failed&&written===offered.size,"Incomplete transfer");
          if(writer)await writer.close();
          else {
            objectUrl=URL.createObjectURL(new Blob(blobParts,{type:"application/octet-stream"}));
            blobParts=[];$("download").href=objectUrl;$("download").download=offered.name;show("download");
          }
          ensure(!failed,"Transfer cancelled");
          send({kind:"complete"});complete=true;clearTimeout(idleTimer);
          status(writer?"File saved successfully.":"Transfer complete. Save the received file.");
        }).catch(()=>fail("Could not finish saving the file."));
        return;
      }
      ensure(ready&&!receivingDone&&event.data instanceof ArrayBuffer&&queued<WINDOW,"Unexpected transfer block");
      const block=event.data;received=nextOffset(received,offered.size,block.byteLength);queued++;
      queue=queue.then(async()=>{
        ensure(!failed,"Transfer cancelled");
        if(writer)await writer.write(block);
        else blobParts.push(block);
        written+=block.byteLength;queued--;report(written,offered.size);refresh();
        send({kind:"ack",offset:written});
      }).catch(()=>fail("Could not write the received file."));
    }catch{fail("Invalid transfer data. File not confirmed.");}
  }
  function attach(dc, sender) {
    ensure(!channel&&dc.label==="snapvere-direct-v1"&&dc.ordered&&dc.maxRetransmits===null&&dc.maxPacketLifeTime===null,"Unexpected data channel");
    channel=dc;channel.binaryType="arraybuffer";
    channel.onopen=()=>{
      refresh();
      if(sender) {
        try{send({kind:"file",id:session,name:safeName(file.name),size:file.size});status("Connected. Waiting for the recipient to accept the file.");}
        catch{fail("Could not offer the selected file.");}
      } else status("Connected. Waiting for the file details.");
    };
    channel.onmessage=sender?senderMessage:receiverMessage;
    channel.onclose=()=>{if(!complete&&!failed)fail("Peer disconnected. Transfer not completed.");};
    channel.onerror=()=>fail("Peer connection failed.");
  }
  function createPeer(stun) {
    ensure(window.isSecureContext&&typeof RTCPeerConnection==="function","A secure WebRTC-capable browser is required");
    pc=new RTCPeerConnection({iceServers:stun?[{urls:"stun:stun.l.google.com:19302"}]:[],iceTransportPolicy:"all"});
    pc.onconnectionstatechange=()=>{if(pc.connectionState==="failed")fail("Direct connection failed. No server relay is available.");};
    return pc;
  }
  function displayCode(value,label) {
    $("code-label").textContent=label;$("code").value=value;show("pairing");
  }
  try {
    if(location.hash) {
      linkSecret=location.hash.slice(1);
      ensure(SECRET.test(linkSecret),"Invalid private link");
      history.replaceState(null,"",location.pathname);
      $("mode").textContent="Receive a file";
      $("description").textContent="Connect to the sender, then choose a local destination. The sender must still be online.";
      show("send-controls",false);show("receive-controls");
    }
  }catch{fail("Invalid invitation. Ask the sender for a fresh invitation.");}
  $("offer").onclick=async()=>{
    $("offer").disabled=true;
    try {
      file=$("source").files[0];
      ensure(file&&file.size>0&&file.size<=MAX_SIZE,"Choose a nonempty file up to 8 GiB");
      safeName(file.name);session=newId();createPeer($("stun").checked);
      attach(pc.createDataChannel("snapvere-direct-v1",{ordered:true}),true);
      status("Discovering a direct connection…");await pc.setLocalDescription(await pc.createOffer());await gathering(pc);
      linkSecret=hex(crypto.getRandomValues(new Uint8Array(32)));identity=await signalIdentity(linkSecret);
      const offer=encodePair({v:1,id:session,type:"offer",sdp:pc.localDescription.sdp});
      await signalRequest(identity,"create",await sealPair(identity,"offer",offer));
      displayCode(location.origin+"/direct#"+linkSecret,"Private sharing link");
      linkSecret=undefined;
      status("Send this link privately. Keep this tab open. The connection invitation expires in ten minutes.");
      const deadline=Date.now()+600000;
      async function poll(){
        if(failed||complete)return;
        if(Date.now()>=deadline){fail("Private link expired. Create a new link.");return;}
        try{
          const answer=await signalRequest(identity,"poll");
          if(failed||complete)return;
          if(answer.box===null){pollTimer=setTimeout(()=>void poll(),2000);return;}
          const pair=decodePair(await openPair(identity,"answer",answer.box),"answer",session);
          await pc.setRemoteDescription({type:"answer",sdp:pair.sdp});
          status("Connecting to recipient…");refresh();
        }catch{fail("Private link expired or connection failed. Create a new link.");}
      }
      void poll();
    }catch(error){fail(error instanceof Error?error.message:"Could not create invitation");}
  };
  $("answer").onclick=async()=>{
    $("answer").disabled=true;
    try {
      ensure(linkSecret,"No invitation");identity=await signalIdentity(linkSecret);linkSecret=undefined;
      const offer=await signalRequest(identity,"offer");
      invitation=decodePair(await openPair(identity,"offer",offer.box),"offer");
      session=invitation.id;createPeer($("receive-stun").checked);
      pc.ondatachannel=event=>{try{attach(event.channel,false);}catch{fail("Unexpected data channel");}};
      status("Discovering a direct connection…");
      await pc.setRemoteDescription({type:"offer",sdp:invitation.sdp});
      await pc.setLocalDescription(await pc.createAnswer());await gathering(pc);
      const answer=encodePair({v:1,id:session,type:"answer",sdp:pc.localDescription.sdp});
      await signalRequest(identity,"answer",await sealPair(identity,"answer",answer));
      status("Connecting to the sender. Keep this tab open.");refresh();
    }catch{fail("Could not create answer. Try a fresh invitation.");}
  };
  $("save").onclick=async()=>{
    $("save").disabled=true;
    try {
      ensure(offered&&!ready&&!failed,"No pending file");
      if(typeof window.showSaveFilePicker==="function"){
        const handle=await window.showSaveFilePicker({suggestedName:offered.name});
        writer=await handle.createWritable();
        if(failed){await writer.abort();return;}
      }else ensure(offered.size<=SMALL_LIMIT,"For large files use a browser with direct file saving, such as desktop Chrome or Edge.");
      ready=true;send({kind:"ready"});report(0,offered.size);refresh();
    }catch(error){
      if(error?.name==="AbortError"){$("save").disabled=false;return;}
      fail(error instanceof Error?error.message:"Could not open destination.");
    }
  };
  $("copy-code").onclick=async()=>{try{await navigator.clipboard.writeText($("code").value);status("Private pairing code copied.");}catch{$("code").select();status("Copy the selected code manually.");}};
  $("cancel").onclick=()=>{failed=true;stop();if(objectUrl)URL.revokeObjectURL(objectUrl);location.replace(location.origin+"/direct");};
  window.addEventListener("pagehide",()=>{failed=true;stop();if(objectUrl)URL.revokeObjectURL(objectUrl);});
}
if(typeof document!=="undefined"&&document.getElementById("snapvere-direct-page"))boot();
