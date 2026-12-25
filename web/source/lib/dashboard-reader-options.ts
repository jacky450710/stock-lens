import {MA_CROSS_PAGE_SIZE} from './screen-ma-cross';
import {hotTrendSymbols} from './hot-stock-ranking';
import {isNewsScreen} from './nas-institutional-reader';
import {isIndexScreen} from './index-tape';
import {validDate,latestCompletedDate} from './data-integrity';
/** Closed option schema shared by the two signed Reader ends; no arbitrary URL/key/SQL. */
export function analyticsReaderOptions(resource:string,params:URLSearchParams):Record<string,string>{
 if(resource==='dashboard'&&params.get('screen')==='gooaye'){
  const symbol=params.get('gooayeSymbol')||'',keys=[...params.keys()];
  if(!/^[0-9]{4}$/.test(symbol)||keys.some(key=>!['screen','gooayeSymbol','resource'].includes(key))||
     new Set(keys).size!==keys.length||(params.has('resource')&&params.get('resource')!==resource))throw Error('MARKET_READER_REQUEST_INVALID');
  return {screen:'gooaye',gooayeSymbol:symbol};
 }
 const screen=params.get('screen');
 if(resource==='dashboard'&&screen==='hot-trends'){
  const date=params.get('date')||'',symbols=params.get('symbols')||'',keys=[...params.keys()];
  if(keys.some(key=>!['screen','date','symbols','resource'].includes(key))||new Set(keys).size!==keys.length||
     (params.has('resource')&&params.get('resource')!==resource)||!validDate(date)||date>latestCompletedDate()||!hotTrendSymbols(symbols)){
   throw Error('MARKET_READER_REQUEST_INVALID');
  }
  return {screen,date,symbols};
 }
 if(resource==='dashboard'&&(screen==='ma-cross-market'||screen==='hot-history-market')){
  const keys=[...params.keys()],refresh=params.get('refresh');
  if(keys.some(key=>!['screen','refresh','resource'].includes(key))||new Set(keys).size!==keys.length||
     (params.has('resource')&&params.get('resource')!==resource)||(refresh!==null&&refresh!=='1')){
   throw Error('MARKET_READER_REQUEST_INVALID');
  }
  return {screen,...(refresh?{refresh}:{})};
 }
 if(resource==='dashboard'&&(screen==='ma-cross'||screen==='hot-history')){
  const keys=[...params.keys()], cursor=params.get('cursor'), generation=params.get('generation'),refresh=params.get('refresh');
  if(keys.some(key=>!['screen','cursor','generation','refresh','resource'].includes(key))||
     new Set(keys).size!==keys.length||(params.has('resource')&&params.get('resource')!==resource)||
     (cursor!==null&&(!/^(0|[1-9]\d{0,2})$/.test(cursor)||Number(cursor)>180||Number(cursor)%MA_CROSS_PAGE_SIZE!==0))||
     (generation!==null&&!/^[A-Za-z0-9_-]{1,64}$/.test(generation))||
     (cursor!==null&&Number(cursor)>0&&!generation)||(refresh!==null&&(refresh!=='1'||!!generation)))throw Error('MARKET_READER_REQUEST_INVALID');
  return Object.fromEntries([...params].filter(([key])=>key!=='resource'));
 }
 const allowed=resource==='dashboard'?['cursor','generation','refresh','meta','screen','symbols','dates','months','window','roots','lean','financialMarket']:resource==='market-summary'?['date','refresh']:[];
 if(resource!=='dashboard'&&resource!=='market-summary'){if(['cursor','generation','date','meta','screen','symbols','window','roots','lean'].some(k=>params.has(k)))throw Error('MARKET_READER_REQUEST_INVALID');return {};}
 if(params.get('symbol')||params.has('resource')&&params.get('resource')!==resource)throw Error('MARKET_READER_REQUEST_INVALID');
 const result:Record<string,string>={};for(const key of allowed)if(params.has(key))result[key]=params.get(key)!;
 if(params.has('cursor')&&(!/^(0|[1-9]\d{0,2})$/.test(result.cursor)||Number(result.cursor)>200))throw Error('MARKET_READER_REQUEST_INVALID');
 if(params.has('generation')&&!/^[A-Za-z0-9_-]{1,64}$/.test(result.generation))throw Error('MARKET_READER_REQUEST_INVALID');
 if(params.has('date')&&(!validDate(result.date)||result.date>latestCompletedDate()))throw Error('MARKET_READER_REQUEST_INVALID');
 if(params.has('lean')&&(resource!=='dashboard'||result.lean!=='1'||params.has('screen')||params.has('roots')||params.has('meta')))throw Error('MARKET_READER_REQUEST_INVALID');
 if(params.has('roots')&&(resource!=='dashboard'||result.roots!=='1'||params.has('screen')||params.has('cursor')||params.has('meta')))throw Error('MARKET_READER_REQUEST_INVALID');
 if(params.has('meta')&&(resource!=='dashboard'||result.meta!=='1'))throw Error('MARKET_READER_REQUEST_INVALID');
 if(params.has('screen')&&(resource!=='dashboard'||!['overview','fundamentals','technical','revenue-history','history','minutes','daily','premarket','premarket-live','market','financials','financial-backup','t86','benchmark','market-chips'].includes(result.screen)&&!isIndexScreen(result.screen)&&!isNewsScreen(result.screen)||params.has('meta')||(params.has('cursor')||params.has('generation'))&&result.screen!=='minutes'))throw Error('MARKET_READER_REQUEST_INVALID');
 const marketRequired=['financials','financial-backup'].includes(result.screen);
 if(marketRequired&&!params.has('financialMarket')||params.has('financialMarket')&&
   ((!marketRequired&&result.screen!=='revenue-history')||!['TWSE','TPEx'].includes(result.financialMarket)))throw Error('MARKET_READER_REQUEST_INVALID');
 if(params.has('window')&&(result.screen!=='history'||!['5','21','60'].includes(result.window)))throw Error('MARKET_READER_REQUEST_INVALID');
 if(params.has('symbols'))throw Error('MARKET_READER_REQUEST_INVALID');
 if(params.has('dates')&&(!['technical','benchmark','t86'].includes(result.screen)||! /^\d{4}-\d{2}-\d{2}(?:,\d{4}-\d{2}-\d{2})?$/.test(result.dates)||result.dates.split(',').some(d=>!validDate(d)||d>latestCompletedDate())))throw Error('MARKET_READER_REQUEST_INVALID');
 if(['benchmark','t86'].includes(result.screen)&&(!result.dates||result.dates.includes(',')))throw Error('MARKET_READER_REQUEST_INVALID');
 if(result.screen==='technical'&&!result.dates)throw Error('MARKET_READER_REQUEST_INVALID');
 if(params.has('months')&&(result.screen!=='revenue-history'||! /^\d{4}-(?:0[1-9]|1[0-2])(?:,\d{4}-(?:0[1-9]|1[0-2]))?$/.test(result.months)||result.months.split(',').some(m=>m>=latestCompletedDate().slice(0,7))))throw Error('MARKET_READER_REQUEST_INVALID');
 if(result.screen==='revenue-history'&&!result.months)throw Error('MARKET_READER_REQUEST_INVALID');
 if(params.has('refresh')&&result.refresh!=='1')throw Error('MARKET_READER_REQUEST_INVALID');
 for(const key of params.keys())if(!['resource','symbol',...allowed].includes(key))throw Error('MARKET_READER_REQUEST_INVALID');
 if(new Set(params.keys()).size!==[...params.keys()].length)throw Error('MARKET_READER_REQUEST_INVALID');return result;
}
