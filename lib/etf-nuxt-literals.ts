import {parse} from 'acorn';
// Decode Nuxt 2's literal hydration data without eval, Function, property access
// to host objects, or executing provider scripts. Reject every non-data node.
export function decodeNuxtLiterals(script:string):unknown{
 if(script.length>2_000_000)throw Error('ETF_EMBEDDED_DATA_TOO_LARGE');
 const program:any=parse(script,{ecmaVersion:2020}),assignment=program.body.find((n:any)=>n.type==='ExpressionStatement'&&n.expression.type==='AssignmentExpression'&&n.expression.left.type==='MemberExpression'&&n.expression.left.object.name==='window'&&n.expression.left.property.name==='__NUXT__')?.expression;
 const call=assignment?.right;if(call?.type!=='CallExpression'||call.callee.type!=='FunctionExpression')throw Error('ETF_NUXT_LITERAL_FORMAT_INVALID');
 const locals=new Map<string,any>();let budget=150_000;
 const key=(v:any)=>{const k=String(v);if(['__proto__','prototype','constructor'].includes(k))throw Error('ETF_NUXT_UNSAFE_PROPERTY');return k};
 function value(n:any):any{
  if(!n||--budget<0)throw Error('ETF_NUXT_DATA_LIMIT');
  if(n.type==='Literal'&&!n.regex&&typeof n.value!=='bigint')return n.value;
  if(n.type==='Identifier'){if(n.name==='undefined')return undefined;if(locals.has(n.name))return locals.get(n.name);throw Error('ETF_NUXT_UNKNOWN_IDENTIFIER')}
  if(n.type==='ArrayExpression')return n.elements.map((x:any)=>x?value(x):null);
  if(n.type==='ObjectExpression'){const out=Object.create(null);for(const p of n.properties){if(p.type!=='Property'||p.kind!=='init'||p.method||p.computed)throw Error('ETF_NUXT_NON_LITERAL');out[key(p.key.name??p.key.value)]=value(p.value)}return out}
  if(n.type==='UnaryExpression'&&['-','+','!','void'].includes(n.operator)){const v=value(n.argument);return n.operator==='-'?-v:n.operator==='+'?+v:n.operator==='!'?!v:undefined}
  if(n.type==='MemberExpression'){const object=value(n.object),k=key(n.computed?value(n.property):n.property.name);if(!object||!Object.hasOwn(object,k))throw Error('ETF_NUXT_UNKNOWN_PROPERTY');return object[k]}
  if(n.type==='SequenceExpression'){let last;for(const x of n.expressions)last=value(x);return last}
  if(n.type==='NewExpression'&&n.callee.type==='Identifier'&&n.callee.name==='Date'&&n.arguments.length===1){const v=value(n.arguments[0]);if(typeof v!=='string'&&typeof v!=='number')throw Error('ETF_NUXT_DATE_INVALID');const d=new Date(v);if(!Number.isFinite(d.getTime()))throw Error('ETF_NUXT_DATE_INVALID');return d.toISOString()}
  if(n.type==='AssignmentExpression'&&n.operator==='='&&n.left.type==='MemberExpression'){const object=value(n.left.object),k=key(n.left.computed?value(n.left.property):n.left.property.name);if(!object||typeof object!=='object')throw Error('ETF_NUXT_ASSIGNMENT_INVALID');return object[k]=value(n.right)}
  throw Error('ETF_NUXT_NON_LITERAL:'+n.type+':'+script.slice(n.start,n.end).slice(0,100));
 }
 for(let i=0;i<call.callee.params.length;i++){const p=call.callee.params[i];if(p.type!=='Identifier')throw Error('ETF_NUXT_NON_LITERAL');locals.set(p.name,value(call.arguments[i]))}
 for(const n of call.callee.body.body){if(n.type==='ReturnStatement')return value(n.argument);if(n.type==='ExpressionStatement')value(n.expression);else throw Error('ETF_NUXT_NON_LITERAL')}
 throw Error('ETF_NUXT_LITERAL_RETURN_MISSING');
}
