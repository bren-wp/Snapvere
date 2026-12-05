// Snapvere by Brendigo
import { useEffect, useRef, useState } from "react";
import { ipc } from "../../lib/ipc";
import { useLanguage } from "../../lib/LanguageProvider";
import { OCR_CONFIDENCE_COPY } from "../../lib/ocrConfidenceCopy";
import { privacyKinds } from "../../lib/ocrPrivacy";
import type { PixelRect, Screenshot } from "../../lib/types";

export default function OfflineOcrPanel({ shot, disabled, onBusy }: {
  shot: Screenshot; disabled: boolean; onBusy: (busy: boolean) => void;
}) {
  const { language: uiLanguage } = useLanguage();
  const [confidence,setConfidence]=useState<number|null>(null);
  const [available,setAvailable]=useState(false),[language,setLanguage]=useState("eng");
  const [models,setModels]=useState<string[]|null>(null);
  const [regionMode,setRegionMode]=useState(false),[persist,setPersist]=useState(false);
  const [region,setRegion]=useState<PixelRect>({x:0,y:0,width:shot.width,height:shot.height});
  const [text,setText]=useState(""),[notice,setNotice]=useState(""),[running,setRunning]=useState(false);
  const active=useRef<string|null>(null);
  useEffect(()=>{
    let mounted=true;
    void ipc.ocrAvailable().then(value=>{if(mounted)setAvailable(value);}).catch(()=>{});
    return ()=>{mounted=false;};
  },[]);
  async function run(action:"recognize"|"read"|"clear"|"copy"|"models"|"export"){
    if(disabled||running||active.current)return;
    const operationId=crypto.randomUUID();
    active.current=operationId;setRunning(true);onBusy(true);setNotice("");
    try{
      if(action==="models"){
        const installed=await ipc.ocrModels();setModels(installed);
        if(!installed.includes(language))setLanguage(installed[0]??"eng");
        setNotice(installed.length?"Installed local models checked.":"No supported local models found. Install language packages using your system package manager.");
      }else if(action==="export"){
        if(await ipc.exportOcrText(text))setNotice("Text exported.");
      }else if(action==="recognize"){
        setText("");setConfidence(null);
        const result=await ipc.recognizeGalleryOcr(shot.id,language,regionMode?region:null,persist&&!regionMode,operationId);
        setText(result.text);setConfidence(result.meanConfidence);
        setNotice(result.text.trim()?"Text recognized locally.":"No text recognized.");
      }else if(action==="read"){
        setText("");setConfidence(null);
        const result=await ipc.readGalleryOcr(shot.id);
        setText(result?.text??"");setConfidence(result?.meanConfidence??null);
        setNotice(result===null?"No matching saved OCR text.":"Saved text verified.");
      }else if(action==="clear"){
        await ipc.clearGalleryOcr(shot.id);setText("");setConfidence(null);setNotice("Saved OCR index removed.");
      }else{
        await ipc.copyOcrText(text);setNotice("Text copied.");
      }
    }catch{setNotice("OCR operation did not complete. Check the local model, image limits or cancellation.");}
    finally{active.current=null;setRunning(false);onBusy(false);}
  }
  const validRegion=Object.values(region).every(Number.isSafeInteger)&&region.x>=0&&region.y>=0&&region.width>0&&region.height>0&&region.x+region.width<=shot.width&&region.y+region.height<=shot.height;
  return <section className="mt-3 space-y-2 rounded-lg border border-border p-3 text-sm">
    <h3 className="font-semibold">Offline OCR</h3>
    {!available?<p className="text-muted">Local OCR requires Tesseract 5 on Linux. No files are sent online.</p>:<>
      <button type="button" className="snapvere-btn-secondary" disabled={disabled} onClick={()=>void run("models")}>Check installed language models</button>
      {models!==null&&<p className="text-muted">{models.length}/6 supported models available. Models are managed by your system package manager.</p>}
      <label className="block">Language model<select className="snapvere-dialog-input" disabled={disabled} value={language} onChange={e=>setLanguage(e.target.value)}>
        <option value="eng" disabled={models!==null&&!models.includes("eng")}>English</option><option value="hrv" disabled={models!==null&&!models.includes("hrv")}>Hrvatski</option><option value="deu" disabled={models!==null&&!models.includes("deu")}>Deutsch</option><option value="fra" disabled={models!==null&&!models.includes("fra")}>Français</option><option value="ita" disabled={models!==null&&!models.includes("ita")}>Italiano</option><option value="spa" disabled={models!==null&&!models.includes("spa")}>Español</option>
      </select></label>
      <label className="block"><input type="checkbox" checked={regionMode} disabled={disabled} onChange={e=>setRegionMode(e.target.checked)}/> Selected region (source pixels)</label>
      {regionMode&&<div className="grid grid-cols-2 gap-2">{(["x","y","width","height"] as const).map(key=><label key={key}>{key}<input className="snapvere-dialog-input" type="number" min={0} step={1} value={region[key]} disabled={disabled} onChange={e=>setRegion(previous=>({...previous,[key]:Number(e.target.value)}))}/></label>)}</div>}
      {!regionMode&&<label className="block"><input type="checkbox" checked={persist} disabled={disabled} onChange={e=>setPersist(e.target.checked)}/> Save text in the local searchable library</label>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="snapvere-btn-primary" disabled={disabled||(models!==null&&!models.includes(language))||(regionMode&&!validRegion)} onClick={()=>void run("recognize")}>Recognize text</button>
        <button type="button" className="snapvere-btn-secondary" disabled={disabled} onClick={()=>void run("read")}>Load saved text</button>
        <button type="button" className="snapvere-btn-secondary" disabled={disabled} onClick={()=>void run("clear")}>Remove saved text</button>
        {running&&<button type="button" className="snapvere-btn-secondary" onClick={()=>{if(active.current)void ipc.cancelGalleryBatch(active.current).catch(()=>{});}}>Cancel OCR</button>}
      </div>
      {running&&<progress aria-label="Local OCR in progress"/>}
      {confidence !== null && <p className="text-muted">{OCR_CONFIDENCE_COPY[uiLanguage]}: {confidence}%</p>}
      {text&&<><textarea className="snapvere-dialog-input w-full" rows={5} readOnly value={text} aria-label="Recognized text"/>
        <button type="button" className="snapvere-btn-secondary" disabled={disabled} onClick={()=>void run("copy")}>Copy text</button>
        <button type="button" className="snapvere-btn-secondary" disabled={disabled} onClick={()=>void run("export")}>Export text</button>
        {privacyKinds(text).length>0&&<p className="text-muted">Review for possible sensitive text: {privacyKinds(text).join(", ")}. Detection can miss private data; review before sharing.</p>}
      </>}
      {notice&&<p role="status">{notice}</p>}
    </>}
  </section>;
}
