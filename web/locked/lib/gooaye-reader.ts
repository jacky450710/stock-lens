import {mentionsForSymbol} from './gooaye-mentions';
import {publishedNewsResponse} from './nas-institutional-reader';

// Compatibility for already open clients using the original per-symbol URL.
export async function getGooayeMentions(symbol:string) {
  try {
    const response = await publishedNewsResponse('gooaye-mentions');
    if (response.ok) return mentionsForSymbol(await response.json(),symbol);
  } catch {
    // An optional supplement may be absent during publication.
  }
  return mentionsForSymbol(null,symbol);
}
