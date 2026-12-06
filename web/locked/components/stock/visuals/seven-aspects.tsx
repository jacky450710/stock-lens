'use client';
import {useMemo} from 'react';
import {sevenAspectView} from '@/lib/stock-visual-data';
import {ChartFrame} from './chart-frame';
export function SevenAspects({data}:{data:any}){
 const view=useMemo(()=>sevenAspectView(data),[data]);
 return <ChartFrame title="七大面向評估" className="seven-aspects"><p className="visual-overall">整體評分：<b>{view.label}</b></p><div className="aspect-nodes">{view.nodes.map(node=><details key={node.key} className={'aspect-node visual-status-'+node.status} data-status={node.status}><summary><span className="aspect-dot" aria-hidden="true">{node.status==='pass'?'✓':node.status==='fail'?'!':node.status==='watch'?'△':'—'}</span><b>{node.label}</b><span>{node.text}</span><small>{node.status}</small></summary><ul>{node.evidence.length?node.evidence.map((reason,i)=><li key={i}>{reason}</li>):<li>目前僅有部分資料</li>}</ul></details>)}</div></ChartFrame>;
}
