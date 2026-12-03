// Snapvere by Brendigo
import {useState} from "react";
import type {Language} from "../../lib/i18n";
import type {cloudLinkChange} from "../../lib/cloudAccount";
export const cloudMediaLinkLabels:Record<Language,readonly [string,string,string,string,string,string,string]>={
 en:["Share link","Anyone with the link can download this file for up to 24 hours. Creating a link replaces the previous one.","Create link","Revoke link","Copy link","Copied","Link revoked"],
 hr:["Podijeli poveznicu","Svatko s poveznicom može preuzeti datoteku do 24 sata. Nova poveznica zamjenjuje prethodnu.","Stvori poveznicu","Opozovi poveznicu","Kopiraj poveznicu","Kopirano","Poveznica opozvana"],
 de:["Link teilen","Jeder mit dem Link kann die Datei bis zu 24 Stunden herunterladen. Ein neuer Link ersetzt den bisherigen.","Link erstellen","Link widerrufen","Link kopieren","Kopiert","Link widerrufen"],
 es:["Compartir enlace","Cualquier persona con el enlace puede descargar el archivo hasta 24 horas. Un enlace nuevo sustituye al anterior.","Crear enlace","Revocar enlace","Copiar enlace","Copiado","Enlace revocado"],
 fr:["Partager un lien","Toute personne disposant du lien peut télécharger le fichier pendant 24 heures au maximum. Un nouveau lien remplace l’ancien.","Créer un lien","Révoquer le lien","Copier le lien","Copié","Lien révoqué"],
 it:["Condividi link","Chiunque abbia il link può scaricare il file per un massimo di 24 ore. Un nuovo link sostituisce il precedente.","Crea link","Revoca link","Copia link","Copiato","Link revocato"],
 pt:["Partilhar ligação","Qualquer pessoa com a ligação pode descarregar o ficheiro durante até 24 horas. Uma nova ligação substitui a anterior.","Criar ligação","Revogar ligação","Copiar ligação","Copiado","Ligação revogada"],
 nl:["Link delen","Iedereen met de link kan het bestand maximaal 24 uur downloaden. Een nieuwe link vervangt de vorige.","Link maken","Link intrekken","Link kopiëren","Gekopieerd","Link ingetrokken"],
 pl:["Udostępnij link","Każdy z linkiem może pobierać plik przez maksymalnie 24 godziny. Nowy link zastępuje poprzedni.","Utwórz link","Unieważnij link","Kopiuj link","Skopiowano","Link unieważniony"],
 cs:["Sdílet odkaz","Kdokoli s odkazem může soubor stáhnout až 24 hodin. Nový odkaz nahradí předchozí.","Vytvořit odkaz","Zneplatnit odkaz","Kopírovat odkaz","Zkopírováno","Odkaz zneplatněn"],
 sk:["Zdieľať odkaz","Ktokoľvek s odkazom môže súbor stiahnuť až 24 hodín. Nový odkaz nahradí predchádzajúci.","Vytvoriť odkaz","Zrušiť odkaz","Kopírovať odkaz","Skopírované","Odkaz zrušený"],
 sl:["Deli povezavo","Vsak s povezavo lahko prenese datoteko največ 24 ur. Nova povezava nadomesti prejšnjo.","Ustvari povezavo","Prekliči povezavo","Kopiraj povezavo","Kopirano","Povezava preklicana"]
};
type Props={language:Language;disabled:boolean;execute:(action:(signal:AbortSignal)=>Promise<void>)=>Promise<void>;fileId:string;token:string;change:typeof cloudLinkChange};
export default function CloudMediaLinkPanel({language,disabled,execute,fileId,token,change}:Props){
 const [title,warning,create,revoke,copy,copied,revoked]=cloudMediaLinkLabels[language];
 const [link,setLink]=useState(""),[message,setMessage]=useState("");
 const button="snapvere-btn-secondary rounded-full px-3 py-2 text-xs disabled:opacity-50";
 return <details className="w-full text-xs"><summary className="cursor-pointer">{title}</summary>
  <p className="mt-1 text-muted">{warning}</p>
  <div className="mt-2 flex flex-wrap gap-2">
   <button type="button" className={button} disabled={disabled} onClick={()=>void execute(async signal=>{setMessage("");setLink("");const result=await change(token,fileId,true,signal);if(result)setLink(result);})}>{create}</button>
   <button type="button" className={button} disabled={disabled} onClick={()=>void execute(async signal=>{await change(token,fileId,false,signal);setLink("");setMessage(revoked);})}>{revoke}</button>
  </div>
  {link&&<div className="mt-2"><input aria-label={title} readOnly value={link} onFocus={event=>event.currentTarget.select()} className="w-full rounded-lg border border-border bg-black/15 p-2"/>
    <button type="button" className={button+" mt-2"} disabled={disabled} onClick={()=>void execute(async()=>{await navigator.clipboard.writeText(link);setMessage(copied);})}>{copy}</button></div>}
  {message&&<p role="status" className="mt-1">{message}</p>}
 </details>;
}
