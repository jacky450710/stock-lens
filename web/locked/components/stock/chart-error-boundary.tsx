
'use client';
import {Component,type ReactNode} from 'react';
/** Local containment only: loading/partial data never activates this boundary. */
export class ChartErrorBoundary extends Component<{children:ReactNode;label:string;onClose?:()=>void},{failed:boolean}>{
 state={failed:false};
 static getDerivedStateFromError(){return {failed:true};}
 render(){if(!this.state.failed)return this.props.children;return <section role="alert" className="td-card chart-error-recovery"><strong>{this.props.label}暫時無法繪製</strong><p>其他頁面與資料仍可使用。</p><button onClick={()=>this.setState({failed:false})}>重新開啟圖表</button>{this.props.onClose&&<button onClick={this.props.onClose}>關閉回放</button>}</section>;}
}
