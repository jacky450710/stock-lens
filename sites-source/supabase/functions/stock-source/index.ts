const jsonHeaders={'content-type':'application/json','cache-control':'no-store'};
const upstreamHeaders={'accept':'application/json,text/plain,*/*','accept-language':'zh-TW,zh;q=0.9','user-agent':'Mozilla/5.0 (compatible; StockLens/1.0)','referer':'https://www.twse.com.tw/'};
Deno.serve(async(req:Request)=>{
 try{
  const u=new URL(req.url),kind=u.searchParams.get('kind')||'';let target='';
  if(kind==='quote'){
   const id=u.searchParams.get('id')||'';if(!/^\d{4,6}$/.test(id))throw Error('invalid id');
   target='https://mis.twse.com.tw/stock/api/getStockInfo.jsp?ex_ch='+encodeURIComponent('tse_'+id+'.tw|otc_'+id+'.tw')+'&json=1&delay=0&_='+Date.now();
  }else if(kind==='t86'){
   const date=u.searchParams.get('date')||'';if(!/^20\d{6}$/.test(date))throw Error('invalid date');
   target='https://www.twse.com.tw/rwd/zh/fund/T86?response=json&selectType=ALLBUT0999&date='+date;
  }else if(kind==='tpex-institutional'){
   target='https://www.tpex.org.tw/openapi/v1/tpex_3insti_daily_trading';
   const date=u.searchParams.get('date');
   if(date){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date)throw Error('invalid historical date');
    target='https://www.tpex.org.tw/www/zh-tw/insti/dailyTrade?'+new URLSearchParams({date:date.replaceAll('-','/'),type:'Daily',response:'json'});
   }
  }else if(kind==='tpex-prices' || kind==='tpex-companies'){
   target='https://www.tpex.org.tw/openapi/v1/'+(kind==='tpex-prices'?'tpex_mainboard_daily_close_quotes':'mopsfin_t187ap03_O');
   const date=u.searchParams.get('date');
   if(date && kind==='tpex-prices'){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||new Date(date).toISOString().slice(0,10)!==date)throw Error('invalid historical date');
    target='https://www.tpex.org.tw/www/zh-tw/afterTrading/dailyQuotes?'+new URLSearchParams({date:date.replaceAll('-','/'),id:'',response:'json'});
   }
  }else if(kind==='yahoo'){
   const id=u.searchParams.get('id')||'',market=u.searchParams.get('market')||'';if(!/^\d{4,6}$/.test(id)||!['TW','TWO'].includes(market))throw Error('invalid symbol');
   target='https://query1.finance.yahoo.com/v8/finance/chart/'+id+'.'+market+'?range=1y&interval=1d';
  }else throw Error('invalid kind');
  const r=await fetch(target,{headers:{...upstreamHeaders,referer:new URL(target).origin+'/'},cache:'no-store',signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error('source '+r.status);
  return new Response(await r.text(),{status:200,headers:jsonHeaders});
 }catch(e){console.error(e);return new Response(JSON.stringify({error:e instanceof Error?e.message:'unavailable'}),{status:502,headers:jsonHeaders})}
});
