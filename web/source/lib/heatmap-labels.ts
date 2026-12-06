/** Canvas labels are measured once per text/font and once per layout; no DOM per tile. */
type Measure = Pick<CanvasRenderingContext2D, 'font' | 'measureText'>;
export type TileLabel = {text: string; x: number; y: number; size: number; weight: number; width: number; height: number};
export type TileText = {mode: 'horizontal' | 'vertical' | 'symbol' | 'hidden'; labels: TileLabel[]};
const measures = new WeakMap<object, Map<string, number>>();
export function tileCompanyLabel(name: unknown, symbol: string) {
 return typeof name === 'string' && name.trim() && !/格子小字體|字體可以縮小|並且變直式/.test(name) ? name.trim() : symbol;
}
function width(ctx: Measure, text: string, size: number, weight = 700) {
 let cache = measures.get(ctx); if (!cache) measures.set(ctx, cache = new Map());
 const font = `${weight} ${size}px system-ui, sans-serif`, key = font + ':' + text;
 if (cache.has(key)) return cache.get(key)!;
 ctx.font = font;
 const metric = ctx.measureText(text), result = Math.max(metric.width, (metric.actualBoundingBoxLeft || 0) + (metric.actualBoundingBoxRight || 0));
 if (cache.size >= 12000) cache.clear(); cache.set(key, result); return result;
}
export function fitHeatmapLabel(ctx: Measure, tile: {width: number; height: number}, stock: {name: string; symbol: string; turnoverValue: number; turnoverEstimated?:boolean;hasTrade?:boolean;limitLabel?:string; changePercent: number|null}, amount: (v: number) => string): TileText {
 const pad = tile.width >= 65 && tile.height >= 40 ? 5 : 1;
 const w = tile.width - pad * 2, h = tile.height - pad * 2;
 if (w < 5 || h < 9) return {mode: 'hidden', labels: []};
 const name = tileCompanyLabel(stock.name, stock.symbol), cap = tile.width >= 110 && tile.height >= 100 ? 22 : tile.width >= 65 && tile.height >= 48 ? 16 : 12;
 const label = (text: string, size: number, y: number, weight = 700): TileLabel => ({text, size, weight, x: pad, y, width: width(ctx, text, size, weight), height: size * 1.2});
 let horizontal = 0;
 for (let size = cap; size >= 9; size--) if (width(ctx, name, size) <= w && size <= h && (size * 1.2 <= h || size === 9)) {horizontal = size; break;}
 // Han glyphs remain upright; each Latin/number run stays horizontal and intact.
 const runs = name.match(/\p{Script=Han}|[^\p{Script=Han}]+/gu) || [];
 let vertical = 0;
 if (tile.height / tile.width >= 1.45 && /\p{Script=Han}/u.test(name)) {
  for (let size = Math.min(18, Math.floor(w)); size >= 9; size--)
   if (runs.every(run => width(ctx, run, size) <= w) && runs.length * size * 1.2 <= h) {vertical = size; break;}
 }
 if (vertical && (!horizontal || vertical >= horizontal * 1.15)) return {mode: 'vertical', labels: runs.map((run, i) => ({...label(run, vertical, pad + i * vertical * 1.2), x: pad + (w - width(ctx, run, vertical)) / 2}))};
 if (horizontal) {
  const labels = [label(name, horizontal, pad)];
  let y = pad + horizontal * 1.2 + 3;
  const secondary = Math.max(9, Math.min(14, horizontal - 2));
  const append = (text: string) => {const row = label(text, secondary, y, 500); if (row.width <= w && y + row.height <= tile.height - pad) {labels.push(row); y += row.height + 3;}};
  if(stock.limitLabel)append(stock.limitLabel);
  if (name !== stock.symbol) append(stock.symbol);
  if (tile.width >= 110 && tile.height >= 100) append((stock.turnoverEstimated?'≈':'')+amount(stock.turnoverValue));
  if (labels.length > 1) append(stock.changePercent===null?'前收未驗證':(stock.hasTrade===false?'參 ':'')+(stock.changePercent > 0 ? '+' : '') + stock.changePercent.toFixed(2) + '%');
  return {mode: name === stock.symbol ? 'symbol' : 'horizontal', labels};
 }
 const glyphs=Array.from(name);
 for (const length of [3,2]) {
  if (glyphs.length<length) continue;
  const short=glyphs.slice(0,length), text=short.join('');
  for (let size=11;size>=9;size--) {
   if (size<=h && width(ctx,text,size)<=w) return {mode:'horizontal',labels:[label(text,size,pad)]};
   if (short.every(ch=>width(ctx,ch,size)<=w) && size*1.2*length<=h)
    return {mode:'vertical',labels:short.map((ch,i)=>label(ch,size,pad+i*size*1.2))};
  }
 }
 for (let size = Math.min(12, cap); size >= 9; size--) if (width(ctx, stock.symbol, size) <= w && size * 1.2 <= h) return {mode: 'symbol', labels: [label(stock.symbol, size, pad)]};
 if (glyphs[0] && width(ctx,glyphs[0],9)<=w) return {mode:'horizontal',labels:[label(glyphs[0],9,pad)]};
 return {mode: 'hidden', labels: []};
}
