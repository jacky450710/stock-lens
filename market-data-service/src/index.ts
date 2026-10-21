import {engineStep} from './daily-engine';
import {datasetPage,engineStatus} from './dataset-reader';
import {authenticate} from './auth';
import {boundedText,canonical,HttpError,LIMITS} from './format';
import {createJob,getJob,publicJob,stepJob} from './jobs';
import {publishedStockHistory,signedHistoryResponse} from './stock-history-reader';
import {latestPublication} from './latest-reader';
import {readPage} from './reader';
import type {Env} from './types';
import {testScheduleTick} from './test-scheduler';
import {checkTpex} from './tpex-check';
import {dailyUpdateStep} from './daily-update';
export default {
  async fetch(req:Request,env:Env):Promise<Response> {
    try {
      if(env.SERVICE_ENABLED!=='1') throw new HttpError(503,'SERVICE_DISABLED');
      const url=new URL(req.url), local=['localhost','127.0.0.1','[::1]'].includes(url.hostname), admin=url.pathname.startsWith('/admin/');
      const body=['POST','PUT'].includes(req.method)&&req.body?await boundedText(req.body):'';
      if(['/update/day','/update/run'].includes(url.pathname)&&req.method!=='POST')throw new HttpError(405,'METHOD_NOT_ALLOWED');
      await authenticate(req,body,env,['/update/day','/update/run'].includes(url.pathname)?'updater':admin?'admin':'reader');
      let data:unknown;
      if(req.method==='POST'&&url.pathname==='/update/run')data=await engineStep(env,body?JSON.parse(body):{});
      else if(req.method==='GET'&&url.pathname==='/v1/dataset')data=await datasetPage(env,url);
      else if(req.method==='GET'&&url.pathname==='/v1/update-status')data=await engineStatus(env);
      else if(req.method==='GET'&&url.pathname==='/v1/stock-history')return signedHistoryResponse(await publishedStockHistory(env,url),req,env);
      else if(req.method==='GET'&&url.pathname==='/v1/latest') data=await latestPublication(env,url);
      else if(req.method==='POST'&&url.pathname==='/update/day') data=await dailyUpdateStep(env,body?JSON.parse(body):{});
      else if(req.method==='POST'&&url.pathname==='/admin/update-day') data=await dailyUpdateStep(env,body?JSON.parse(body):{});
      else if(req.method==='POST'&&url.pathname==='/admin/source-check/tpex') data=await checkTpex(env,JSON.parse(body));
      else if(req.method==='POST'&&url.pathname==='/admin/test-scheduler/tick') data=await testScheduleTick(env);
      else if(req.method==='POST'&&url.pathname==='/admin/jobs') data=await createJob(env,JSON.parse(body),local);
      else if(req.method==='POST'&&/^\/admin\/jobs\/[a-f0-9]{64}\/step$/.test(url.pathname)) {
        const input=body?JSON.parse(body):{}; data=await stepJob(env,url.pathname.split('/')[3],input.batchSize??LIMITS.batch);
      } else if(req.method==='GET'&&/^\/admin\/jobs\/[a-f0-9]{64}$/.test(url.pathname)) {
        const job=await getJob(env.MARKET_DB,url.pathname.split('/')[3]);if(!job) throw new HttpError(404,'JOB_NOT_FOUND');data=publicJob(job);
      } else if(req.method==='GET'&&url.pathname==='/v1/snapshot') data=await readPage(env,url,local);
      else throw new HttpError(404,'NOT_FOUND');
      return Response.json(data,{headers:{'cache-control':'no-store','x-service-version':'market-phase1-1','x-content-type-options':'nosniff'}});
    } catch(error) {
      const status=error instanceof HttpError?error.status:400,code=error instanceof HttpError?error.message:'REQUEST_REJECTED';
      return Response.json({error:code},{status,headers:{'cache-control':'no-store'}});
    }
  },
  async scheduled(_event:unknown,env:Env){if(env.ENGINE_SCHEDULE_ENABLED==='1'){const result=await engineStep(env,{scheduled:true});const r=result as any;console.log(JSON.stringify({event:'daily_engine_tick',dataset:r.dataset??null,date:r.date,status:r.status??r.job?.stage,jobId:r.jobId??r.job?.id??null,errorCode:r.errorCode??r.job?.last_error??null,steps:r.steps}));return result;}return env.DAILY_UPDATE_ENABLED==='1'?dailyUpdateStep(env,{scheduled:true}):testScheduleTick(env);},
};
