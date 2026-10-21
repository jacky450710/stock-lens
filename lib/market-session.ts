/** Asia/Taipei dates are candidates only; official date/status establishes publication. */
export function marketSession(now:Date=new Date()){
 const t=new Date(now.getTime()+8*3600000);if(!Number.isFinite(t.getTime()))throw Error('MARKET_CLOCK_INVALID');
 const date=t.toISOString().slice(0,10),minute=t.getUTCHours()*60+t.getUTCMinutes(),weekend=[0,6].includes(t.getUTCDay());
 const candidate=new Date(t);if(minute<810)candidate.setUTCDate(candidate.getUTCDate()-1);
 while([0,6].includes(candidate.getUTCDay()))candidate.setUTCDate(candidate.getUTCDate()-1);
 return {timezone:'Asia/Taipei',calendarDate:date,candidateDate:candidate.toISOString().slice(0,10),canCheckDaily:!weekend&&minute>=960&&minute<1440,reason:weekend?'WEEKEND':minute<960?'BEFORE_OFFICIAL_CHECK_WINDOW':minute>=1440?'AFTER_CHECK_WINDOW':'OFFICIAL_PUBLICATION_UNVERIFIED'};
}
