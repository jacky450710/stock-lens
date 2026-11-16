import {createGateway,restRpc,PROJECT} from './handler.ts';
const setting=(name:string)=>Deno.env.get(name);
const handler=createGateway(()=>({secret:setting('LOCKED_V2_GATEWAY_SECRET'),pagesSecret:setting('LOCKED_V2_GATEWAY_PAGES_SECRET'),adminUuid:setting('MEMBERSHIP_ADMIN_MEMBER_ID')}),async(op,payload)=>{
 if(setting('SUPABASE_URL')!==PROJECT)throw Error('PROJECT_MISMATCH');
 const key=setting('SUPABASE_SERVICE_ROLE_KEY');if(!key)throw Error('SERVICE_NOT_CONFIGURED');
 return restRpc(key)(op,payload);
});
Deno.serve(handler);

