import {assertDataset,type DatasetKind} from './publication-gate';
import {readSnapshot,writeSnapshot} from './server-snapshot';
export async function validateBeforeWrite(kind:DatasetKind,symbol:string,value:any,context:Parameters<typeof assertDataset>[2]={}){
 try{return assertDataset(kind,value,{...context,symbol});}
 catch(e){const reason=e instanceof Error?e.message:'VALIDATION_FAILED';await writeSnapshot(`validation-failure:${kind}:${symbol}`,{dataset:kind,symbol,reason,occurredAt:Date.now()},null).catch(()=>{});throw e;}
}

export async function markDatasetPublished(kind:DatasetKind,symbol:string){const key=`validation-failure:${kind}:${symbol}`,old=await readSnapshot<any>(key);if(old?.data&&!old.data.resolvedAt)await writeSnapshot(key,{...old.data,resolvedAt:Date.now()},null);}
