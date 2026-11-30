// Snapvere by Brendigo
export const BLOCK:number, WINDOW:number, MAX_SIZE:number;
export type Identity={room:string;key:CryptoKey};
export type Pair={v:1;id:string;type:"offer"|"answer";sdp:string};
export function safeName(name:string):string;
export function encodePair(pair:Pair):string;
export function decodePair(text:string,role:"offer"|"answer",id?:string):Pair;
export function signalIdentity(secret:string):Promise<Identity>;
export function sealPair(identity:Identity,role:"offer"|"answer",pair:string):Promise<string>;
export function openPair(identity:Identity,role:"offer"|"answer",box:string):Promise<string>;
export function signalRequest(identity:Identity,action:"create"|"offer"|"poll"|"answer",box?:string,desktop?:boolean,signal?:AbortSignal):Promise<{box?:string|null}>;
