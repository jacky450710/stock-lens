import {AsyncLocalStorage} from 'node:async_hooks';
type RuntimeBindings=Record<string,unknown>;
const requestBindings=new AsyncLocalStorage<RuntimeBindings>();
/** Pages supplies bindings on fetch(). Keep them scoped across async SSR/Reader calls. */
export function withSourceRuntime<T>(bindings:RuntimeBindings,read:()=>T):T{return requestBindings.run(bindings,read);}
export function sourceRuntimeBindings(fallback:RuntimeBindings):RuntimeBindings{return requestBindings.getStore()??fallback;}
