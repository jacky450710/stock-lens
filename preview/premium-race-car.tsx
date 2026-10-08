import {useId} from 'react';

/** Preview artwork only. Positioning remains the validated CDP view's responsibility. */
export function PremiumRaceCar({x,y,width=188,height=64}:{x:number;y:number;width?:number;height?:number}){
 const id=useId();
 return <svg x={x} y={y} width={width} height={height} viewBox="0 0 320 108" className="premium-race-car" aria-hidden="true">
  <defs>
   <linearGradient id={id+'-body'} x1="0" y1="0" x2="0.3" y2="1"><stop className="car-paint-light"/><stop offset=".35" className="car-paint"/><stop offset="1" className="car-paint-shadow"/></linearGradient>
   <linearGradient id={id+'-metal'} x1="0" y1="0" x2="1" y2="1"><stop className="car-metal-light"/><stop offset=".5" className="car-metal"/><stop offset="1" className="car-metal-shadow"/></linearGradient>
   <radialGradient id={id+'-tyre'}><stop className="car-tyre-inner"/><stop offset=".7" className="car-tyre-dark"/><stop offset="1" className="car-tyre-rim"/></radialGradient>
  </defs>
  {[92,261].map(cx=><g key={'far-'+cx} className="car-far-wheel" data-wheel="far"><ellipse cx={cx} cy="56" rx="17" ry="19" fill={`url(#${id}-tyre)`}/><ellipse cx={cx} cy="56" rx="10" ry="12" fill={`url(#${id}-metal)`}/><ellipse cx={cx} cy="56" rx="5" ry="6" className="car-hub"/></g>)}
  <ellipse className="car-ground-shadow" cx="165" cy="94" rx="137" ry="8"/>
  <path className="car-carbon" d="M20 71 79 61 228 65 297 82 307 88 97 90 30 86Z"/>
  <path className="car-paint-stroke" d="M29 32 27 19 67 22 73 34 69 56 40 62Z" fill={`url(#${id}-body)`}/>
  <path className="car-carbon" d="m35 27 31 5-2 6-28-5ZM286 81l28 2 1 8-37-3Z"/>
  <path className="car-paint-stroke" d="M36 65 83 48 147 41 182 50 230 63 287 74 303 83 276 86 213 72 184 77 88 75 44 84Z" fill={`url(#${id}-body)`}/>
  <path className="car-paint-stroke" d="m94 50 31-25 26-5 31 10 20 28-24 8-48-8Z" fill={`url(#${id}-body)`}/>
  <path className="car-air-intake" d="m142 19 19-5 17 7-2 12-27-3Z"/>
  <path className="car-cockpit" d="m175 40 22 2 10 18-21 1-21-7Z"/>
  <path d="m167 42 29-3 16 15" className="car-halo"/>
  <path className="car-helmet" d="M184 43c0-8 11-10 16-5l4 9-18 2Z"/>
  <path className="car-visor" d="m188 41 14-1 2 5-15 1Z"/>
  <path className="car-body-highlight" d="m84 53 44-14 39 1m38 21 74 15m-154-9 36 2"/>
  <path className="car-carbon" d="m112 68 18-6 53 8-15 8-44-3Z"/>
  <path className="car-brand-stripe" d="m116 54 40 2 21 10-37-5Z"/>
  <path d="m184 70 52 7m-145-2 27 0" className="car-suspension"/>
  {[76,247].map(cx=><g key={cx} data-wheel="near">
   <circle cx={cx} cy="78" r="23" fill={`url(#${id}-tyre)`}/>
   <circle cx={cx} cy="78" r="18" className="car-sidewall"/>
   <circle cx={cx} cy="78" r="12" fill={`url(#${id}-metal)`}/>
   <circle cx={cx} cy="78" r="8" className="car-hub"/>
   <path d={`M${cx-10} 78h20M${cx} 68v20M${cx-7} 71l14 14M${cx+7} 71l-14 14`} className="car-spokes"/>
   <circle cx={cx} cy="78" r="3" className="car-bolt"/>
  </g>)}
 </svg>;
}
