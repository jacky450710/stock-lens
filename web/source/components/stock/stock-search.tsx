'use client';
import {useEffect,useMemo,useRef,useState} from 'react';
import {Search,RefreshCw} from 'lucide-react';
import {Combobox,ComboboxInput,ComboboxContent,ComboboxList,ComboboxItem} from '@/components/ui/combobox';
import {decodeStockName} from '@/lib/stock-display';
import catalog from '@/lib/data/stocks.json';
import {isStockSymbol,matches,normalize,resolve,type Stock} from '@/lib/catalog';
import type {TodayQuote} from '@/lib/today-dashboard-model';
import {stockQuery,stockRequestKey,STOCK_TRADING_DAY_TTL} from '@/lib/stock-client-cache';

type SearchQuote=Pick<TodayQuote,'symbol'|'market'|'name'>;

// Keep the bundled list searchable while the live catalog is still loading.
export function searchCatalog(remote:Stock[],quotes?:SearchQuote[]){
 const stocks=new Map<string,Stock>();
 function add(id:string,name:string,market:string,fullName?:string){
  if(!id||!isStockSymbol(id))return;
  const previous=stocks.get(id);
  const short=decodeStockName(name);
  stocks.set(id,{id,name:short&&short!==id?short:previous?.name||id,
   fullName:decodeStockName(fullName)||previous?.fullName||short,
   market:market==='TWSE'?'上市':market==='TPEx'?'上櫃':market||previous?.market||''});
 }
 for(const s of catalog.stocks)add(s.id,s.name,s.market,s.fullName);
 for(const s of remote)if(s)add(s.id,s.name,s.market,s.fullName);
 if(Array.isArray(quotes))for(const q of quotes)if(q)add(q.symbol,q.name,q.market);
 return [...stocks.values()];
}

export function StockSearch({busy,onSearch,onSectorSearch,quotes,placeholder,compact=false}:{
 busy:boolean;onSearch:(id:string)=>void;onSectorSearch?:(query:string)=>boolean;quotes?:SearchQuote[];placeholder?:string;compact?:boolean;
}){
 const [query,setQuery]=useState(''),[remote,setRemote]=useState<Stock[]>([]);
 const [message,setMessage]=useState(''),[open,setOpen]=useState(false);
 const [catalogReady,setCatalogReady]=useState(false),[catalogNote,setCatalogNote]=useState('');
 const form=useRef<HTMLFormElement>(null);
 useEffect(()=>{
  const controller=new AbortController(),{signal}=controller;
  void stockQuery(stockRequestKey('catalog','stock-search'),'/api/search',{signal},STOCK_TRADING_DAY_TTL,
   data=>Array.isArray(data?.stocks),data=>!data.partial).then(data=>{
   if(signal.aborted)return;
   setRemote(data.stocks);
   setCatalogReady(true);
   if(data.partial)setCatalogNote('部分市場名單暫未更新，可直接輸入股號。');
  }).catch(()=>{
   if(signal.aborted)return;
   setCatalogReady(true);
   setCatalogNote('最新名稱清單暫時無法載入，仍可用現有名單或股號查詢。');
  });
  return ()=>controller.abort();
 },[]);
 const stocks=useMemo(()=>searchCatalog(remote,quotes),[remote,quotes]);
 const suggestions=useMemo(()=>matches(stocks,query).slice(0,12),[stocks,query]);
 function choose(id:string){
  setMessage('');setOpen(false);
  form.current?.querySelector('input')?.blur();
  onSearch(id);
 }
 function submit(){
  const result=resolve(stocks,query);
  const id=result.id||suggestions[0]?.id;
  if(id){choose(id);return;}
  if(onSectorSearch?.(query)){setMessage('');setOpen(false);return;}
  setMessage(!catalogReady?'名稱清單載入中，請稍候或直接輸入股號。':result.error||'請輸入股號或股名');
  setOpen(true);
 }
 return <div className={"stock-search"+(compact?" stock-search-compact":"")}>
  <form ref={form} onSubmit={e=>{e.preventDefault();submit()}}>
   <Search size={18}/>
   <Combobox items={suggestions} filter={null} inputValue={query} value={null} open={open}
    autoHighlight={!isStockSymbol(normalize(query))||suggestions[0]?.id===normalize(query)}
    onOpenChange={setOpen} onInputValueChange={v=>{setQuery(v);setMessage('')}}
    itemToStringLabel={(s:Stock)=>s.name} onValueChange={(s:Stock|null)=>{if(s)choose(s.id)}}>
    <ComboboxInput className="stock-combobox-input" aria-label={placeholder||"輸入台股股號或股名"}
     placeholder={placeholder||"個股、ETF 代號或名稱"} showTrigger={false} autoComplete="off" maxLength={60}
     enterKeyHint="search" onKeyDown={e=>{if(e.key==='Enter'&&e.nativeEvent.isComposing)e.preventDefault()}}/>
    <ComboboxContent className="stock-options" align="center">
     <ComboboxList>{(s:Stock)=><ComboboxItem key={s.id} value={s} className="stock-option">
      <b>{s.id}</b><span>{s.name}</span><small>{s.market}</small>
     </ComboboxItem>}</ComboboxList>
     {!suggestions.length&&<p className="search-empty">{query?catalogReady?'沒有名稱建議，可直接輸入股號查詢。':'正在載入名稱清單…':'輸入股號、公司名稱或部分名稱'}</p>}
    </ComboboxContent>
   </Combobox>
   <button aria-busy={busy} type="submit" aria-label={compact?(onSectorSearch?"搜尋股票或板塊":"搜尋股票"):undefined}>
    {busy?<RefreshCw size={16} className="spin"/>:<Search size={16}/>} {compact?'':busy?'分析中':'分析股票'}
   </button>
  </form>
  <p className="search-hint" hidden={compact&&!message&&!catalogNote} role={message?'alert':undefined}>
   {message||catalogNote||'支援股號、股名與部分名稱，例如「台積」'}
  </p>
 </div>;
}
