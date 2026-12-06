// Bounded XLSX reader for official holdings downloads; no macros/formula execution.
const unescape=(s:string)=>s.replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#(\d+);/g,(_,n)=>String.fromCodePoint(+n));
const texts=(s:string)=>[...s.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map(m=>unescape(m[1])).join('');
export async function xlsxRows(bytes:ArrayBuffer):Promise<string[][]>{
 if(bytes.byteLength>8_000_000)throw Error('ETF_DOWNLOAD_TOO_LARGE');const v=new DataView(bytes),raw=new Uint8Array(bytes),files=new Map<string,string>();let end=bytes.byteLength-22;
 while(end>=Math.max(0,bytes.byteLength-65557)&&v.getUint32(end,true)!==0x06054b50)end--;
 if(end<0||v.getUint32(end,true)!==0x06054b50)throw Error('ETF_XLSX_DIRECTORY_INVALID');
 const count=v.getUint16(end+10,true);if(count>200)throw Error('ETF_XLSX_TOO_MANY_ENTRIES');let p=v.getUint32(end+16,true),total=0;
 for(let i=0;i<count;i++){
  if(v.getUint32(p,true)!==0x02014b50)throw Error('ETF_XLSX_ENTRY_INVALID');
  const method=v.getUint16(p+10,true),packed=v.getUint32(p+20,true),size=v.getUint32(p+24,true),n=v.getUint16(p+28,true),extra=v.getUint16(p+30,true),comment=v.getUint16(p+32,true),offset=v.getUint32(p+42,true),name=new TextDecoder().decode(raw.slice(p+46,p+46+n));p+=46+n+extra+comment;
  if(!/^xl\/(sharedStrings.xml|worksheets\/[^/]+\.xml)$/.test(name))continue;
  total+=size;if(size>8_000_000||total>16_000_000)throw Error('ETF_XLSX_INFLATION_LIMIT');
  const start=offset+30+v.getUint16(offset+26,true)+v.getUint16(offset+28,true),data=raw.slice(start,start+packed);let output:Uint8Array;
  if(method===0)output=data;else if(method===8){const stream=new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));const reader=stream.getReader(),chunks:Uint8Array[]=[];let length=0;while(true){const r=await reader.read();if(r.done)break;length+=r.value.length;if(length>size||length>8_000_000){await reader.cancel();throw Error('ETF_XLSX_INFLATION_LIMIT')}chunks.push(r.value)}output=new Uint8Array(length);let pos=0;for(const c of chunks){output.set(c,pos);pos+=c.length}}else throw Error('ETF_XLSX_COMPRESSION_UNSUPPORTED');
  if(output.length!==size)throw Error('ETF_XLSX_SIZE_MISMATCH');const charset=output[0]===0xff&&output[1]===0xfe?'utf-16le':output[0]===0xfe&&output[1]===0xff?'utf-16be':'utf-8';files.set(name,new TextDecoder(charset).decode(output).replace(/<(\/?)[A-Za-z_][A-Za-z0-9_.-]*:/g,'<$1'));
 }
 const strings=[...(files.get('xl/sharedStrings.xml')||'').matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map(m=>texts(m[1])),rows:string[][]=[];
 for(const [name,xml] of files)if(name.startsWith('xl/worksheets/'))for(const row of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)){
  const cells:string[]=[];for(const c of row[1].matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g)){const address=c[1].match(/\br="([A-Z]+)\d+"/)?.[1];if(!address)continue;let index=0;for(const a of address)index=index*26+a.charCodeAt(0)-64;const val=c[2].match(/<v\b[^>]*>([\s\S]*?)<\/v>/)?.[1]||'';cells[index-1]=/\bt="s"/.test(c[1])?strings[+val]||'':/\bt="inlineStr"/.test(c[1])?texts(c[2]):unescape(val)}rows.push(cells.map(c=>c||''));
 }
 if(!rows.length)throw Error('ETF_XLSX_ROWS_EMPTY');return rows;
}
