// Snapvere by Brendigo
// Direct WebRTC transfer: no upload API, persistence or signaling service.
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
  let queue=Promise.resolve(), idleTimer;
  function refresh() {
    clearTimeout(idleTimer);
    idleTimer=setTimeout(()=>fail("Transfer timed out. Create a new invitation."),120000);
  }
  function stop() {
    clearTimeout(idleTimer);
    if(channel)channel.close();
    if(pc)pc.close();
    if(writer&&!complete)void writer.abort().catch(()=>{});
    blobParts=[];
  }
  function fail(message) {
    if(failed||complete)return;
    failed=true;status(message);stop();
    for(const id of ["offer","answer","connect","save"])$(id).disabled=true;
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
      invitation=decodePair(location.hash.slice(1),"offer");
      session=invitation.id;
      // Do not keep the received SDP in the browser's visible history.
      history.replaceState(null,"",location.pathname);
      $("mode").textContent="Receive a file";
      $("description").textContent="Create an answer, send it back privately, then choose a local destination when the sender connects.";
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
      displayCode(location.origin+"/direct#"+encodePair({v:1,id:session,type:"offer",sdp:pc.localDescription.sdp}),"Private invitation link");
      show("accept-controls");status("Send the invitation privately. Keep this tab open.");
    }catch(error){fail(error instanceof Error?error.message:"Could not create invitation");}
  };
  $("answer").onclick=async()=>{
    $("answer").disabled=true;
    try {
      ensure(invitation,"No invitation");createPeer($("receive-stun").checked);
      pc.ondatachannel=event=>{try{attach(event.channel,false);}catch{fail("Unexpected data channel");}};
      status("Discovering a direct connection…");
      await pc.setRemoteDescription({type:"offer",sdp:invitation.sdp});
      await pc.setLocalDescription(await pc.createAnswer());await gathering(pc);
      displayCode(encodePair({v:1,id:session,type:"answer",sdp:pc.localDescription.sdp}),"Private answer code");
      status("Send this answer privately to the sender. Keep this tab open.");refresh();
    }catch{fail("Could not create answer. Try a fresh invitation.");}
  };
  $("connect").onclick=async()=>{
    $("connect").disabled=true;
    try {
      const answer=decodePair($("answer-code").value.trim(),"answer",session);
      await pc.setRemoteDescription({type:"answer",sdp:answer.sdp});
      $("answer-code").value="";status("Connecting to recipient…");refresh();
    }catch{fail("Invalid answer or direct connection unavailable.");}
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
if(typeof document!=="undefined")boot();
