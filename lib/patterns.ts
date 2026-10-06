import type {Bar} from './analysis';
export type PatternMatch={type:'W'|'M',label:string,state:'candidate'|'confirmed'|'failed'|'expired'|'completed',status:string,neck:number,neckIndex:number,points:number[],boundary:number,confirmed:boolean,target:number|null,quality:number,horizon:number,tolerance:number,difference:number,depth:number,breakDate:string|null,breakIndex:number|null,date:string,advice:string,preview:{date:string,close:number}[],anchors:{date:string,price:number,label:string}[]};
export function detectPatterns(input:Bar[],now=new Date()){
 const local=new Date(now.getTime()+28800000),today=local.toISOString().slice(0,10),closed=input.filter(b=>b.date<today||(b.date===today&&local.getUTCHours()*60+local.getUTCMinutes()>=870)),n=closed.length-1;
 const empty=(type:'W'|'M')=>({type,status:'未偵測到明確型態',neck:null,points:[],confirmed:false,advice:'沒有足夠的雙轉折結構；先依趨勢與支撐壓力觀察，不強套型態。'});
 if(closed.length<30)return {w:empty('W'),m:empty('M'),selected:null,conflict:false,date:closed.at(-1)?.date||null,excludedProvisional:closed.length!==input.length};
 const tr=closed.map((b,i)=>Math.max(b.high-b.low,i?Math.abs(b.high-closed[i-1].close):0,i?Math.abs(b.low-closed[i-1].close):0)),atr=tr.slice(-14).reduce((a,b)=>a+b,0)/14,buffer=Math.max(atr*.15,closed[n].close*.001);
 const tolerance=Math.max(.015,Math.min(.06,atr/closed[n].close*1.5)),all=new Map<string,PatternMatch>();
 for(const type of ['W','M'] as const){const w=type==='W';for(const horizon of [60,120,240]){for(const width of [2,3,5]){
  const price=(i:number)=>w?closed[i].low:closed[i].high;
  const pivots=closed.map((_,i)=>i).filter(i=>i>=Math.max(10,n-horizon+1,width)&&i<=n-width&&Array.from({length:width},(_,k)=>k+1).every(k=>w?price(i)<price(i-k)&&price(i)<price(i+k):price(i)>price(i-k)&&price(i)>price(i+k)));
  for(let r=1;r<pivots.length;r++)for(let l=r-1;l>=0;l--){const a=pivots[l],z=pivots[r],span=z-a;if(span>80)break;if(span<6||n-z>60)continue;
   const base=(price(a)+price(z))/2,diff=Math.abs(price(a)-price(z))/base;if(diff>tolerance)continue;
   const between=closed.slice(a+1,z),neck=w?Math.max(...between.map(b=>b.high)):Math.min(...between.map(b=>b.low)),ni=closed.findIndex((b,i)=>i>a&&i<z&&(w?b.high===neck:b.low===neck));
   if(ni-a<2||z-ni<2)continue;const symmetry=Math.min(ni-a,z-ni)/Math.max(ni-a,z-ni);if(symmetry<.25)continue;
   const depth=w?neck-base:base-neck;if(depth<Math.max(base*.02,atr*1.2))continue;
   const boundary=w?Math.min(price(a),price(z)):Math.max(price(a),price(z));
   if(between.some(b=>w?b.low<boundary-buffer:b.high>boundary+buffer))continue;
   const prior=closed.slice(Math.max(0,a-15),a),approach=w?Math.max(...prior.map(b=>b.high))-price(a):price(a)-Math.min(...prior.map(b=>b.low));if(approach<depth*.65)continue;
   let breakIndex:number|null=null,failed=false,completed=false;
   const targetRaw=w?neck+depth:neck-depth,target=targetRaw>0?targetRaw:null;
   for(let i=z+1;i<=n;i++){const b=closed[i];if(w?b.close<boundary-buffer:b.close>boundary+buffer)failed=true;
    if(breakIndex===null&&(w?b.close>neck+buffer:b.close<neck-buffer))breakIndex=i;
    else if(breakIndex!==null&&(w?b.close<neck-buffer:b.close>neck+buffer))failed=true;
    if(breakIndex!==null&&target!==null&&(w?b.high>=target:b.low<=target))completed=true;
   }
   const expired=n-z>45||(breakIndex!==null&&n-breakIndex>30);
   const state:PatternMatch['state']=failed?'failed':completed?'completed':expired?'expired':breakIndex!==null?'confirmed':'candidate';
   const confirmed=state==='confirmed',status=state==='failed'?'突破失敗／結構失效':state==='completed'?'量度目標曾觸及・歷史型態':state==='expired'?'型態過期・不再追蹤':confirmed?(w?'收盤突破頸線':'收盤跌破頸線'):(w?'雙底候選・等待突破':'雙頂候選・等待跌破');
   const quality=Math.round(25*(1-diff/tolerance)+20*Math.min(1,depth/(atr*4||1))+15*symmetry+20*Math.max(0,1-(n-z)/60)+(confirmed?20:10));
   const advice=state==='failed'?'原型態已失效，停止沿用其進出計畫，等待新結構。':state==='completed'||state==='expired'?'此為歷史型態，不以舊頸線作新的追價訊號。':w?(confirmed?'已出現收盤突破，優先觀察回測頸線能否守穩與量能配合；跌回頸線下方則重新評估。進場仍須通過下方風報與停損檢查。':'尚未突破頸線，先等待收盤確認，不把右底當成已完成買點。'):(confirmed?'已出現收盤跌破，持股優先檢查防守與減碼條件，暫緩新增多單；重返頸線上方則重新評估。':'雙頂仍是候選，留意頸線支撐，不因外觀像 M 就判定跌勢已成立。');
   const start=Math.max(0,a-5),p:PatternMatch={type,label:w?'W 底（雙底）':'M 頭（雙頂）',state,status,neck,neckIndex:ni,points:[a,z],boundary,confirmed,target,quality,horizon,tolerance:tolerance*100,difference:diff*100,depth,breakDate:breakIndex===null?null:closed[breakIndex].date,breakIndex,date:closed[n].date,advice,preview:closed.slice(start).map(b=>({date:b.date,close:b.close})),anchors:[{date:closed[a].date,price:price(a),label:w?'左底':'左頂'},{date:closed[ni].date,price:neck,label:'頸線'},{date:closed[z].date,price:price(z),label:w?'右底':'右頂'}]};
   const key=type+':'+a+':'+z,old=all.get(key);if(!old||p.quality>old.quality)all.set(key,p);
  }
 }}}
 const active=(p:PatternMatch)=>p.state==='confirmed'||p.state==='candidate';
 const rank=(p:PatternMatch)=>(active(p)?1000:0)+p.quality+(p.state==='confirmed'?12:0)-(n-(p.breakIndex??p.points[1]))*.5;
 const candidates=[...all.values()].sort((a,b)=>rank(b)-rank(a));
 const w=candidates.find(p=>p.type==='W')||empty('W'),m=candidates.find(p=>p.type==='M')||empty('M');
 const eligible=candidates.filter(p=>active(p)&&p.quality>=55),first=eligible[0],opposite=first?eligible.find(p=>p.type!==first.type):null;
 const conflict=!!(first&&opposite&&first.state===opposite.state&&Math.abs(rank(first)-rank(opposite))<6);
 return {w,m,selected:conflict?null:first||null,conflict,date:closed[n].date,excludedProvisional:closed.length!==input.length,tolerance:tolerance*100,candidateCount:candidates.length};
}
