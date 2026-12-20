'use client';
import {useScrollStrip} from './use-scroll-strip';
import {selectStockPool} from '@/lib/market-session';
export const STOCK_DETAIL_TABS=[{id:'chips',label:'籌碼'},{id:'tdcc',label:'大戶'},{id:'bull-bear',label:'多空'},{id:'technical',label:'技術'},{id:'fundamentals',label:'基本面'},{id:'overview',label:'總覽'},{id:'decision',label:'決策'}] as const;
export type StockDetailTab=typeof STOCK_DETAIL_TABS[number]['id'];
export const STOCK_TAB_STORAGE='stock-lens-premium-detail-tab-v2';
export function openTechnicalStock(symbol:string,pool:string[],origin:string,onPick:(symbol:string)=>void){
 selectStockPool(pool,origin);
 try{localStorage.setItem(STOCK_TAB_STORAGE,'technical');}catch{}
 const url=new URL(location.href);
 url.searchParams.set('detailTab','technical');
 history.replaceState(history.state,'',url);
 onPick(symbol);
}

export function stockTabFromSearch(search:string,saved?:string|null):StockDetailTab{const tab=new URLSearchParams(search).get('detailTab');return STOCK_DETAIL_TABS.find(t=>t.id===tab)?.id||STOCK_DETAIL_TABS.find(t=>t.id===saved)?.id||'chips';}
// Numeric legacy selections are deliberately ignored; IDs retain their meaning after reorder.
export function StockDetailTabs({value,onChange}:{value:StockDetailTab;onChange:(tab:StockDetailTab)=>void}){
 const strip=useScrollStrip<HTMLDivElement>(value);
 return <div ref={strip} className="stock-detail-tabs" role="tablist" aria-label="個股分析分類">{STOCK_DETAIL_TABS.map((tab,i)=><button key={tab.id} id={'stock-tab-'+tab.id} type="button" role="tab" aria-selected={value===tab.id} aria-controls={'stock-panel-'+tab.id} tabIndex={value===tab.id?0:-1} onClick={()=>onChange(tab.id)} onKeyDown={e=>{let index:number;if(e.key==='ArrowRight')index=(i+1)%STOCK_DETAIL_TABS.length;else if(e.key==='ArrowLeft')index=(i+STOCK_DETAIL_TABS.length-1)%STOCK_DETAIL_TABS.length;else if(e.key==='Home')index=0;else if(e.key==='End')index=STOCK_DETAIL_TABS.length-1;else return;e.preventDefault();const next=STOCK_DETAIL_TABS[index];onChange(next.id);document.getElementById('stock-tab-'+next.id)?.focus();document.getElementById('stock-tab-'+next.id)?.scrollIntoView({block:'nearest',inline:'nearest'})}}>{tab.label}</button>)}</div>;
}
