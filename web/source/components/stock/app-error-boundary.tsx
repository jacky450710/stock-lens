'use client';
import {Component,type ReactNode} from 'react';

type Props={label:string;children:ReactNode;navigation?:ReactNode;resetKey?:string};
const recoveryKey='stock-lens:chunk-reloaded';

export function isChunkLoadError(error:unknown){
 const detail=error as {name?:unknown;message?:unknown}|null;
 const message=typeof error==='string'?error:typeof detail?.message==='string'?detail.message:'';
 return detail?.name==='ChunkLoadError'||
  /ChunkLoadError|loading (?:CSS )?chunk.+failed|failed to fetch dynamically imported module|error loading dynamically imported module|importing a module script failed|unable to preload CSS/i.test(message);
}

export function reloadMissingChunk(error:unknown){
 if(typeof window==='undefined'||!isChunkLoadError(error))return false;
 try{
  if(window.sessionStorage.getItem(recoveryKey))return false;
  window.sessionStorage.setItem(recoveryKey,'1');
  window.location.reload();
  return true;
 }catch{return false;}
}

export function loadWithChunkRecovery<T>(load:()=>Promise<T>){
 return load().catch(error=>{reloadMissingChunk(error);throw error;});
}

export class AppErrorBoundary extends Component<Props,{failure:'chunk'|'render'|null}>{
 state:{failure:'chunk'|'render'|null}={failure:null};

 static getDerivedStateFromError(error:unknown){
  return {failure:isChunkLoadError(error)?'chunk' as const:'render' as const};
 }

 componentDidCatch(error:Error){reloadMissingChunk(error);}

 componentDidUpdate(previous:Props){
  if(this.state.failure&&previous.resetKey!==this.props.resetKey)this.setState({failure:null});
 }

 private onPreloadError=(event:Event)=>{
  reloadMissingChunk((event as Event&{payload?:unknown}).payload);
 };
 private onImportRejection=(event:PromiseRejectionEvent)=>{
  if(reloadMissingChunk(event.reason))event.preventDefault();
 };
 componentDidMount(){
  if(!this.props.navigation)return;
  window.addEventListener('vite:preloadError',this.onPreloadError);
  window.addEventListener('unhandledrejection',this.onImportRejection);
 }
 componentWillUnmount(){
  window.removeEventListener('vite:preloadError',this.onPreloadError);
  window.removeEventListener('unhandledrejection',this.onImportRejection);
 }

 render(){
  const {failure}=this.state;
  if(!failure)return this.props.children;
  return <>
   <section className="panel app-error-recovery" role="alert" aria-label={this.props.label+'載入異常'}>
    <h2>{this.props.label}暫時無法顯示</h2>
    <p>{failure==='chunk'?'畫面所需的程式檔未能載入。':'畫面元件未能完成顯示。'}</p>
    <button type="button" onClick={()=>failure==='chunk'?window.location.reload():this.setState({failure:null})}>重新載入</button>
   </section>
   {this.props.navigation}
  </>;
 }
}
