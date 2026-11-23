'use client';
import {Component,type ReactNode} from 'react';

type Props={label:string;children:ReactNode;navigation?:ReactNode};

export class AppErrorBoundary extends Component<Props,{failure:'chunk'|'render'|null}>{
 state:{failure:'chunk'|'render'|null}={failure:null};

 static getDerivedStateFromError(error:unknown){
  const chunk=error instanceof Error&&(
   error.name==='ChunkLoadError'||/failed to fetch dynamically imported module|importing a module script failed|loading chunk.+failed/i.test(error.message)
  );
  return {failure:chunk?'chunk' as const:'render' as const};
 }

 render(){
  const {failure}=this.state;
  if(!failure)return this.props.children;
  const reload=()=>{
   if(failure==='chunk'||this.props.navigation)window.location.reload();
   else this.setState({failure:null});
  };
  return <>
   <section className="panel app-error-recovery" role="alert" aria-label={this.props.label+'載入異常'}>
    <h2>{this.props.label}暫時無法顯示</h2>
    <p>{failure==='chunk'?'畫面所需的程式檔未能載入。':'畫面元件未能完成顯示。'}</p>
    <button type="button" onClick={reload}>重新載入</button>
   </section>
   {this.props.navigation}
  </>;
 }
}
