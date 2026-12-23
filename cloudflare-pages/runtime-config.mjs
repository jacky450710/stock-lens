export const SOURCE_PUBLIC_FETCH_FLAG='global_fetch_strictly_public';
export const SOURCE_ID='appgprj_6ac7d3e5dd448191a733e606cae4b7b2';
export const LOCKED_ID='appgprj_6ad569d4c89c8191a573bd4568f3bcda';
export function pagesRuntimeConfig(projectId,name,sourceName='stock-lens-unlocked-jacky'){
 for(const value of [name,sourceName])if(!/^[a-z0-9][a-z0-9-]{1,55}$/.test(value))throw Error('PAGES_PROJECT_INVALID');if(![SOURCE_ID,LOCKED_ID].includes(projectId))throw Error('PAGES_IDENTITY_INVALID');
 const vars=projectId===SOURCE_ID?{STOCK_LENS_MODE:'unlocked',DATA_JOB_OWNER_PRIVATE:'1',SOURCE_UPDATER_ENABLED:'0',MARKET_READER_V2_ENABLED:'1'}:{STOCK_LENS_MODE:'locked',LOCKED_V2_MEMBER_BACKEND:'supabase',LOCKED_V2_SITE_ID:LOCKED_ID,LOCKED_V2_MEMBER_GATEWAY_URL:'https://hjlsuzqnomxfqpskposg.supabase.co/functions/v1/locked-v2-member-gateway',LOCKED_V2_MARKET_READS_ENABLED:'1',LOCKED_V2_READER_TRANSPORT:'r2-binding',LOCKED_V2_MARKET_READER_URL:`https://${sourceName}.pages.dev/api/locked-v2-market-reader`};
 return {name,pages_build_output_dir:'pages-dist',compatibility_date:'2026-05-15',compatibility_flags:projectId===SOURCE_ID?['nodejs_compat',SOURCE_PUBLIC_FETCH_FLAG]:['nodejs_compat'],vars,...(projectId===LOCKED_ID?{r2_buckets:[{binding:'STOCK_LENS_R2',bucket_name:'stock-lens-private'}]}:{})};
}
