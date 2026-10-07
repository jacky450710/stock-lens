// Synthetic fixtures are confined to tests; never persisted to a production binding.
export function fixture(){
 const dates=[];const d=new Date();d.setUTCDate(d.getUTCDate()-2);while(dates.length<80){if(![0,6].includes(d.getUTCDay()))dates.unshift(d.toISOString().slice(0,10));d.setUTCDate(d.getUTCDate()-1)}
 const bars=dates.map((date,i)=>{const close=100+i*.3+Math.sin(i/3),previousClose=i?100+(i-1)*.3+Math.sin((i-1)/3):100;return {symbol:'2330',market:'上市',date,tradeDate:date,open:close-.2,high:close+2,low:close-2,close,volume:10000000+i*10000,previousClose,previousTradeDate:i?dates[i-1]:new Date(Date.parse(date)-86400000).toISOString().slice(0,10),change:close-previousClose,changePct:(close-previousClose)/previousClose*100,source:'TWSE',integrityVersion:'integrity-v1',changeUnavailable:false}});
 const days=bars.slice(-40).map(b=>({date:b.date,foreign:100000,trust:20000,dealer:-10000,total:110000}));
 const now=new Date();const rows=Array.from({length:24},(_,i)=>({symbol:'2330',month:new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth()-24+i,1)).toISOString().slice(0,7),revenue:1000000000+i*10000000,source:'MOPS',fetchedAt:now.toISOString()}));
 const metric=n=>({value:n,source:'TWSE',dataDate:bars.at(-1).date,stale:false});
 const adjusted=bars.map(b=>({...b,adjustmentFactor:1,corporateActionRevision:'verified-fixture-revision'}));
 const news={news:[{title:'本機測試：公司公布營收資訊',source:'測試來源',publishedAt:new Date(Date.now()-3600000).toISOString(),url:'https://example.com/test-news',stockSymbol:'2330'}],sources:[{status:'ready'}],status:'ready',stale:false,snapshotUpdatedAt:now.toISOString()};
 return {id:'2330',name:'台積電',market:'上市',bars,revenueHistory:rows,valuation:{pe:metric(20),pb:metric(3),yield:metric(3)},newsSnapshot:news,adjustedBars:adjusted,adjustmentVersion:'verified-fixture-revision',datasets:{rawPrice:{value:bars},adjustedPrice:{value:{adjusted,revision:'verified-fixture-revision'}},institutional:{value:{days}},revenue:{value:{rows}},valuation:{value:{pe:metric(20),pb:metric(3),yield:metric(3)}},news:{value:news}}};
}
