import {env} from 'cloudflare:workers';
import hosting from '../../../.openai/hosting.json';
import {marketReadonlyExport} from '../../../lib/market-readonly-export';

export const dynamic='force-dynamic';
function handle(request:Request) {
  const vars=env as any;
  return marketReadonlyExport(request,{siteId:hosting.project_id,upstream:vars.PREMIUM_DATA_UPSTREAM,enabled:vars.PREMIUM_MARKET_EXPORT_ENABLED,adminIds:vars.PREMIUM_MARKET_EXPORT_ADMIN_IDS,secret:vars.PREMIUM_DATA_SYNC_KEY,db:vars.DB});
}
export const GET=handle;
export const POST=handle;
