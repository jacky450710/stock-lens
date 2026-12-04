import './decision-score.css';

export function DecisionScoreBadge({score,date}:{score:number|null|undefined;date?:string}){
 const available=typeof score==='number'&&Number.isFinite(score);
 const tone=!available?'unknown':score>=85?'gold':score>=75?'red':score>=70?'yellow':'green';
 const text=available?`${score}分`:'—';
 return <span className="decision-score-badge" data-score-tone={tone}
  title={available?`決策分數 ${text}${date?` · 日 K ${date}`:''}`:'決策分數尚未取得'}
  aria-label={available?`決策分數 ${text}`:'決策分數尚未取得'}>{text}</span>;
}
