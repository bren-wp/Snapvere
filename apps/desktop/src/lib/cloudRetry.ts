// Snapvere by Brendigo
// Retry only explicitly classified transient failures. A new attempt starts
// at sync_begin and re-reads the authoritative server offset.
export function waitCloudRetry(ms:number,signal:AbortSignal):Promise<void>{
 return new Promise((resolve,reject)=>{
  if(signal.aborted){reject(signal.reason);return;}
  const cancel=()=>{clearTimeout(timer);signal.removeEventListener("abort",cancel);reject(signal.reason);};
  const timer=setTimeout(()=>{signal.removeEventListener("abort",cancel);resolve();},ms);
  signal.addEventListener("abort",cancel,{once:true});
 });
}
export async function retryCloudOperation<T>(
 operation:()=>Promise<T>,retryable:(error:unknown)=>boolean,signal:AbortSignal,
 wait:(ms:number,signal:AbortSignal)=>Promise<void>=waitCloudRetry
):Promise<T>{
 const delays=[1000,3000,9000];
 for(let attempt=0;;attempt++){
  signal.throwIfAborted();
  try{return await operation();}
  catch(error){
   signal.throwIfAborted();
   if(attempt>=delays.length||!retryable(error))throw error;
   await wait(delays[attempt],signal);
  }
 }
}
