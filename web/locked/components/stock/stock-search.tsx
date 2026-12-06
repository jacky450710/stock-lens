'use client';
import {useEffect,useMemo,useState} from 'react';
import {Search,RefreshCw} from 'lucide-react';
import {Combobox,ComboboxInput,ComboboxContent,ComboboxList,ComboboxItem} from '@/components/ui/combobox';
import {decodeStockName,chineseStockName} from '@/lib/stock-display';
import {matches,resolve,Stock} from '@/lib/catalog';
import {stockQuery,stockRequestKey,STOCK_SEARCH_DEBOUNCE,STOCK_TRADING_DAY_TTL} from '@/lib/stock-client-cache';
export function StockSearch({busy,onSearch,onSectorSearch,placeholder,compact=false}:{busy:boolean,onSearch:(id:string)=>void;onSectorSearch?:(query:string)=>boolean;placeholder?:string;compact?:boolean}){
 const [query,setQuery]=useState(''),[stocks,setStocks]=useState<Stock[]>([]),[message,setMessage]=useState(''),[open,setOpen]=useState(false),[catalogReady,setCatalogReady]=useState(false),[catalogNote,setCatalogNote]=useState('');
 const [suggestionQuery,setSuggestionQuery]=useState('');
 useEffect(()=>{
  const controller=new AbortController(),{signal}=controller;
  void stockQuery(stockRequestKey('catalog','stock-search'),'/api/search',{signal},STOCK_TRADING_DAY_TTL,
   data=>Array.isArray(data?.stocks),data=>!data.partial).then(data=>{
   if(signal.aborted)return;
   setStocks(data.stocks.map((stock:Stock)=>({...stock,name:decodeStockName(stock.name)||chineseStockName(stock.id),fullName:decodeStockName(stock.fullName)})));
   setCatalogReady(true);
   if(data.partial)setCatalogNote('部分市場名單暫未更新，可直接輸入股號。');
  }).catch(()=>{
   if(signal.aborted)return;
   setCatalogReady(true);
   setCatalogNote('名稱清單暫時無法載入，仍可輸入股號。');
  });
  return ()=>controller.abort();
 },[]);
 useEffect(()=>{
  const timer=setTimeout(()=>setSuggestionQuery(query.trim()),STOCK_SEARCH_DEBOUNCE);
  return ()=>clearTimeout(timer);
 },[query]);
 const suggestions=useMemo(()=>suggestionQuery===query.trim()?matches(stocks,suggestionQuery).slice(0,12):[],[stocks,query,suggestionQuery]);
 function submit(){if(onSectorSearch?.(query)){setMessage('');setOpen(false);return;}const result=resolve(stocks,query);if(result.id){setMessage('');setOpen(false);onSearch(result.id)}else{setMessage(!catalogReady?'名稱清單載入中，請稍候或直接輸入股號。':result.error||'請輸入股號或股名');setOpen(true)}}
 return <div className={"stock-search"+(compact?" stock-search-compact":"")}><form onSubmit={e=>{e.preventDefault();submit()}}><Search size={18}/><Combobox items={suggestions} filter={null} inputValue={query} value={null} open={open} onOpenChange={setOpen} onInputValueChange={v=>{setQuery(v);setMessage('')}} itemToStringLabel={(s:Stock)=>s.name} onValueChange={(s:Stock|null)=>{if(s){setQuery(`${s.id} ${s.name}`);setMessage('');setOpen(false);onSearch(s.id)}}}><ComboboxInput className="stock-combobox-input" aria-label={placeholder||"輸入台股股號或股名"} placeholder={placeholder||"股號或股名，例如 台光電"} showTrigger={false} autoComplete="off" maxLength={60} onKeyDown={e=>{if(e.key==='Enter'&&(e.nativeEvent as KeyboardEvent).isComposing)e.preventDefault()}}/><ComboboxContent className="stock-options"><ComboboxList>{(s:Stock)=><ComboboxItem key={s.id} value={s} className="stock-option"><b>{s.id}</b><span>{s.name}</span><small>{s.market}</small></ComboboxItem>}</ComboboxList>{suggestionQuery===query.trim()&&suggestions.length===0&&<p className="search-empty">{query?catalogReady?'沒有名稱建議，可直接輸入股號查詢。':'正在載入名稱清單…':'輸入股號、公司名稱或部分名稱'}</p>}</ComboboxContent></Combobox><button aria-busy={busy} type="submit" aria-label={compact?"搜尋股票或板塊":undefined}>{busy?<RefreshCw size={16} className="spin"/>:<Search size={16}/>} {compact?'':busy?'分析中':'分析股票'}</button></form><p className="search-hint" hidden={compact&&!message&&!catalogNote} role={message?'alert':undefined}>{message||catalogNote||'支援股號、股名與部分名稱，例如「台積」'}</p></div>
}
