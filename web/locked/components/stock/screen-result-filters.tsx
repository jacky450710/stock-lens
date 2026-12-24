'use client';

import {useEffect,useReducer} from 'react';
import {
 defaultResultFilters,groupScreenResults,lotThresholds,updateResultFilters,type ResultFilters,
} from '@/lib/screen-result-filters';

export function useScreenResultFilters(){
 return useReducer(updateResultFilters,defaultResultFilters);
}

export function ScreenQuoteFilters({filters,dispatch}:{
 filters:ResultFilters;dispatch:ReturnType<typeof useScreenResultFilters>[1];
}){
 return <div className="screen-quick-filters">
  <fieldset><legend>最小成交量（張）</legend>
   <div className="screen-quick-chips">
    {lotThresholds.map(lots=><button key={lots} type="button" aria-pressed={filters.minimumLots===lots}
      onClick={()=>dispatch({type:'volume',value:lots})}>
     {lots===0?'不限':`≥ ${lots.toLocaleString('zh-TW')} 張`}
    </button>)}
    <button type="button" aria-pressed={filters.excludeLimitUp} onClick={()=>dispatch({type:'limit'})}>排除漲停</button>
   </div>
  </fieldset>
 </div>;
}

export function useScreenIndustry<T>(rows:readonly T[],filters:ResultFilters,industryFor:(row:T)=>string,
 dispatch:ReturnType<typeof useScreenResultFilters>[1],pending:boolean){
 const result=groupScreenResults(rows,filters.industry,industryFor);
 useEffect(()=>{
  if(!pending&&filters.industry&&!result.industry)dispatch({type:'industry',value:null});
 },[pending,filters.industry,result.industry,dispatch]);
 return result;
}

export function ScreenIndustryStrip({groups,total,industry,dispatch}:{
 groups:[string,number][];total:number;industry:string|null;dispatch:ReturnType<typeof useScreenResultFilters>[1];
}){
 return <div className="screen-industry-filter">
  <strong>族群分布快篩</strong>
  <div className="screen-quick-chips" role="group" aria-label="族群分布快篩">
   <button type="button" aria-pressed={industry===null} onClick={()=>dispatch({type:'industry',value:null})}>
    全部 ({total.toLocaleString('zh-TW')})
   </button>
   {groups.map(([name,count])=><button key={name} type="button" aria-pressed={industry===name}
     onClick={()=>dispatch({type:'industry',value:name})}>
    {name} <b>{count.toLocaleString('zh-TW')}</b>
   </button>)}
  </div>
 </div>;
}
