import {decodeStockName} from './stock-display';

export type LineStock={symbol:string;name:string;market:'TWSE'|'TPEx'};
const normalize=(text:string)=>text.normalize('NFKC').toUpperCase().replace(/臺/g,'台');
const escape=(text:string)=>text.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');

export function stocksInLineMessage(input:string,stocks:LineStock[]){
 const bySymbol=new Map(stocks.map(stock=>[stock.symbol,stock]));
 const names=new Map<string,LineStock|null>();
 for(const stock of stocks){
  const name=normalize(decodeStockName(stock.name));
  if(name.length<2||/^\d+$/.test(name))continue;
  const prior=names.get(name);
  names.set(name,prior===undefined||prior?.symbol===stock.symbol?stock:null);
 }

 const text=normalize(input);
 const hits:{stock:LineStock;index:number}[]=[];
 const namePattern=[...names.keys()].sort((a,b)=>b.length-a.length).map(escape).join('|');
 if(namePattern){
  for(const match of text.matchAll(new RegExp(namePattern,'gu'))){
   const at=match.index!,name=match[0],stock=names.get(name);
   if(!stock)continue;
   const before=text[at-1]||'',after=text[at+name.length]||'';
   if(/^[A-Z0-9]/.test(name)&&/[A-Z0-9]/.test(before)||/[A-Z0-9]$/.test(name)&&/[A-Z0-9]/.test(after))continue;
   hits.push({stock,index:at});
  }
 }

 for(const match of text.matchAll(/(?<![\dA-Z])\d{4}(?![\dA-Z])/g)){
  const symbol=match[0],stock=bySymbol.get(symbol),at=match.index!;
  if(!stock)continue;
  const tail=text.slice(at+4,at+22),head=text.slice(Math.max(0,at-18),at);
  const marked=/(?:#|股號\s*[:：]?\s*|代號\s*[:：]?\s*)$/.test(head)||/^\.TWO?\b/.test(tail);
  if(!marked){
   if(/(?:\d[.,]|NT\$?|[¥＄$]|(?:金額|價格|價位|張數|股數|新台幣|台幣|港幣|美元|人民幣)[:：]?)\s*$/.test(head)||/^\s*(?:[.,]\d|[/-]\d|[:：]\d|年|月|日|元|萬|億|千|張|股(?!價|票)|點(?!評)|筆|口|手|份|%)/.test(tail))continue;
   // Year-like tickers are ambiguous in prose, but a standalone ticker line is valid.
   if(/^(?:19|20)\d{2}$/.test(symbol)){
    const line=text.slice(text.lastIndexOf('\n',at-1)+1,text.indexOf('\n',at)===-1?undefined:text.indexOf('\n',at)).trim();
    if(line!==symbol)continue;
   }
  }
  hits.push({stock,index:at});
 }
 hits.sort((a,b)=>a.index-b.index);
 return [...new Map(hits.map(hit=>[hit.stock.symbol,hit.stock])).values()];
}
