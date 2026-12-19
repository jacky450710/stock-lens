export const premiumThemeKey='stock-lens-premium-theme';
export const premiumChrome={dark:'#0B0F17',light:'#F4F8FC'} as const;
export type PremiumTheme='light'|'dark';
export function resolvePremiumTheme(saved:string|null,systemLight:boolean|null):PremiumTheme{
 return saved==='light'||saved==='dark'?saved:systemLight===true?'light':'dark';
}
// Runs before body paint. Only the visual preference is persisted; no member/session data.
export const premiumThemeBootstrap=`(()=>{let saved=null;try{saved=localStorage.getItem('${premiumThemeKey}')}catch{}let light=null;try{light=window.matchMedia('(prefers-color-scheme: light)').matches}catch{}const theme=saved==='light'||saved==='dark'?saved:light===true?'light':'dark';document.documentElement.classList?.toggle('dark',theme==='dark');document.documentElement.classList?.toggle('light',theme==='light');document.documentElement.dataset.theme=theme;document.documentElement.style.colorScheme=theme;document.querySelector('meta[name="theme-color"]')?.setAttribute('content',theme==='light'?'${premiumChrome.light}':'${premiumChrome.dark}')})()`;
