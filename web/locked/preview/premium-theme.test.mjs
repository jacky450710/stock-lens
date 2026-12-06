import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {loadTS} from '../tests/load-ts.mjs';
const {resolvePremiumTheme,premiumThemeBootstrap,premiumThemeKey}=await loadTS('preview/premium-theme-policy.ts');
const read=p=>readFileSync(p,'utf8');
test('saved light preference overrides system dark',()=>assert.equal(resolvePremiumTheme('light',false),'light'));
test('saved dark preference overrides system light',()=>assert.equal(resolvePremiumTheme('dark',true),'dark'));
test('first visit respects system light',()=>assert.equal(resolvePremiumTheme(null,true),'light'));
test('first visit respects system dark',()=>assert.equal(resolvePremiumTheme(null,false),'dark'));
test('unknown preference uses dark fallback',()=>assert.equal(resolvePremiumTheme('invalid',null),'dark'));
test('pre-paint bootstrap restores theme and browser chrome without touching data',()=>{
 const document={documentElement:{dataset:{},style:{}},querySelector:()=>({setAttribute:(key,value)=>{document.chrome=value}})};
 const storage=new Map([[premiumThemeKey,'light']]);
 vm.runInNewContext(premiumThemeBootstrap,{document,localStorage:{getItem:key=>storage.get(key)},window:{matchMedia:()=>({matches:false})}});
 assert.equal(document.documentElement.dataset.theme,'light');assert.equal(document.chrome,'#F4F8FC');assert.equal(storage.size,1);
});
test('blocked storage and missing system API do not break initial render',()=>{
 const document={documentElement:{dataset:{},style:{}},querySelector:()=>null};
 vm.runInNewContext(premiumThemeBootstrap,{document,localStorage:{getItem:()=>{throw Error('blocked')}},window:{}});
 assert.equal(document.documentElement.dataset.theme,'dark');
});
test('provider changes visual preference only; analysis children keep identity',()=>{
 const source=read('preview/premium-theme.tsx');assert.doesNotMatch(source,/fetch\(|location\.reload|cloneElement|key=\{|decisionEngine|resolveStockData/);
 assert.match(source,/<ThemeContext.Provider[^>]+>\{children\}/);assert.match(source,/localStorage.setItem\(premiumThemeKey,next\)/);
});
test('whole app, member gate and administrator have the same accessible theme controls',()=>{
 assert.ok(read('app/layout.tsx').includes('<PremiumThemeProvider>{children}'));
 for(const path of ['components/stock/stock-home.tsx','preview/premium-hero.tsx','components/member/member-portal.tsx','components/member/admin-panel.tsx','app/admin/page.tsx'])assert.match(read(path),/PremiumTheme(Toggle|Header)/);
 const source=read('preview/premium-theme.tsx');assert.match(source,/Sun,Moon/);assert.match(source,/aria-label=\{label\}/);assert.match(read('preview/premium-theme.css'),/min-height:44px/);
});
test('Daylight keeps brand, readable semantic text, market red/green and dark race tyres',()=>{
 const css=read('preview/premium-theme.css');for(const value of ['#F4F8FC','#FFFFFF','#15283D','#526579','#087F69','#E6F8F2','#DCE6F0','#287CBD'])assert.ok(css.includes(value));
 assert.match(css,/--mm-buy:#C82D47;--mm-sell:#087F69/);assert.match(css,/--mm-car-carbon:#172337/);
});
test('Premium Locked gates the shared core while Unlocked bypasses membership',()=>{
 assert.match(read('app/page.tsx'),/locked\(\)\?<LockedGate><StockHome memberNavigation\/><\/LockedGate>:<StockHome\/>/);
 assert.match(read('lib/membership.ts'),/PBKDF2/);assert.match(read('app/admin/page.tsx'),/await requireAdmin/);
 assert.match(read('app/api/admin/members/route.ts'),/await requireAdmin/);
});
