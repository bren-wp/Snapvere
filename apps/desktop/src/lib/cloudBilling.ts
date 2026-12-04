// Snapvere by Brendigo
const endpoint="https://snpv.re/cloud/api.php";
type Action="account"|"billing_refresh"|"billing_checkout"|"billing_portal"|"device_billing_status"|"device_billing_refresh"|"device_billing_checkout"|"device_billing_portal";
import {validCloudPassword,validMfaCode} from "./cloudAccount.ts";
export type BillingProof={password:string;mfa:string};
const states=["incomplete","incomplete_expired","trialing","active","past_due","canceled","unpaid","paused"] as const;
const invoiceStates=["draft","open","paid","uncollectible","void"] as const;
type Summary={checkedAt:number;status:typeof states[number];cancelAtPeriodEnd:boolean;invoice:null|{status:typeof invoiceStates[number];currency:string;amountPaid:number;amountDue:number;created:number}};
export type BillingStatus={account:string;quota:number;expires:number;uploadAllowed:boolean;billingAvailable:boolean;hasSubscription:boolean;summary:Summary|null};
const uint=(value:unknown):value is number=>typeof value==="number"&&Number.isSafeInteger(value)&&value>=0;
const time=(value:unknown):value is number=>uint(value)&&value<=253402300799;
async function request(action:Action,token:string,signal:AbortSignal,transport:typeof fetch,proof?:BillingProof){
 if(!/^[a-f0-9]{64}$/.test(token))throw new Error("Invalid account authorization");
 if(action.startsWith("device_")&&(!proof||!validCloudPassword(proof.password)||proof.mfa!==""&&!validMfaCode(proof.mfa)))throw new Error("Invalid billing proof");
 signal.throwIfAborted();
 const response=await transport(endpoint+"?action="+action,{method:action==="account"?"GET":"POST",headers:{Authorization:"Bearer "+token,...(proof?{"Content-Type":"application/json"}:{})},
   ...(proof?{body:JSON.stringify({password:proof.password,mfa:proof.mfa})}:{}),
   credentials:"omit",redirect:"error",cache:"no-store",referrerPolicy:"no-referrer",signal:AbortSignal.any([signal,AbortSignal.timeout(60000)])});
 if(!response.ok||!response.body||!response.headers.get("content-type")?.startsWith("application/json")){
   await response.body?.cancel().catch(()=>{});throw new Error("Billing unavailable");
 }
 const reader=response.body.getReader(),buffer=new Uint8Array(8192);let length=0;
 try{for(;;){signal.throwIfAborted();const part=await reader.read();if(part.done)break;if(part.value.length>buffer.length-length)throw new Error("Billing response too large");buffer.set(part.value,length);length+=part.value.length;}}
 finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
 signal.throwIfAborted();
 return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(buffer.subarray(0,length)));
}
export async function readCloudBilling(token:string,account:string,signal:AbortSignal,transport:typeof fetch=fetch):Promise<BillingStatus>{
 return parseStatus(await request("account",token,signal,transport),account,false);
}
function parseStatus(result:any,account:string,deviceSession:boolean):BillingStatus{
 if(!/^[a-f0-9]{32}$/.test(account)||result?.account!==account||result.deviceSession!==deviceSession
    ||!uint(result.quota)||result.quota<1||!time(result.expires)||typeof result.uploadAllowed!=="boolean"
    ||typeof result.billingAvailable!=="boolean"||typeof result.hasSubscription!=="boolean")throw new Error("Invalid billing account");
 let summary:Summary|null=null;
 if(result.billingSummary!=null){
   const value=result.billingSummary;
   if(!time(value.checkedAt)||value.checkedAt<1||!states.includes(value.status)||typeof value.cancelAtPeriodEnd!=="boolean")throw new Error("Invalid subscription summary");
   let invoice:Summary["invoice"]=null;
   if(value.invoice!==null){
     const inv=value.invoice;
     if(!inv||!invoiceStates.includes(inv.status)||typeof inv.currency!=="string"||!/^[a-z]{3}$/.test(inv.currency)
       ||!uint(inv.amountPaid)||!uint(inv.amountDue)||!time(inv.created)||inv.created<1)throw new Error("Invalid invoice summary");
     invoice={status:inv.status,currency:inv.currency,amountPaid:inv.amountPaid,amountDue:inv.amountDue,created:inv.created};
   }
   summary={checkedAt:value.checkedAt,status:value.status,cancelAtPeriodEnd:value.cancelAtPeriodEnd,invoice};
 }
 return {account,quota:result.quota,expires:result.expires,uploadAllowed:result.uploadAllowed,billingAvailable:result.billingAvailable,hasSubscription:result.hasSubscription,summary};
}
export async function refreshCloudBilling(token:string,account:string,signal:AbortSignal,transport:typeof fetch=fetch){
 const result=await request("billing_refresh",token,signal,transport);
 if(result?.updated!==true)throw new Error("Billing refresh not confirmed");
 return readCloudBilling(token,account,signal,transport);
}
export async function cloudBillingLink(token:string,portal:boolean,signal:AbortSignal,transport:typeof fetch=fetch){
 const result=await request(portal?"billing_portal":"billing_checkout",token,signal,transport);
 return hostedUrl(result,portal);
}
function hostedUrl(result:any,portal:boolean){
 const raw=result?.url;
 const origin=portal?"https://billing.stripe.com":"https://checkout.stripe.com";
 if(typeof raw!=="string"||raw.length>4096||!raw.startsWith(origin+"/")||/[\x00-\x20\x7f\\]/.test(raw))throw new Error("Invalid hosted payment URL");
 const url=new URL(raw);
 if(url.origin!==origin||url.username||url.password||url.port)throw new Error("Invalid hosted payment URL");
 return url.href;
}

export async function readDeviceBilling(token:string,account:string,proof:BillingProof,refresh:boolean,signal:AbortSignal,transport:typeof fetch=fetch):Promise<BillingStatus>{
 return parseStatus(await request(refresh?"device_billing_refresh":"device_billing_status",token,signal,transport,proof),account,true);
}
export async function deviceBillingLink(token:string,portal:boolean,proof:BillingProof,signal:AbortSignal,transport:typeof fetch=fetch){
 return hostedUrl(await request(portal?"device_billing_portal":"device_billing_checkout",token,signal,transport,proof),portal);
}
