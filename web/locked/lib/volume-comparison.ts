type VolumeBar = {volume:number; volumeBasis?:string; volumeBasisPending?:boolean; provider?:string; source?:string};

function comparable(current:VolumeBar, prior:VolumeBar){
 if(current.volumeBasis && prior.volumeBasis) return current.volumeBasis===prior.volumeBasis;
 if(current.provider || prior.provider || current.source || prior.source)
  return current.provider===prior.provider && current.source===prior.source;
 return current.volumeBasis===prior.volumeBasis;
}

export function recentVolume(current:VolumeBar, history:VolumeBar[]){
 const prior=history.slice(-20).filter(bar=>Number.isFinite(bar.volume)&&bar.volume>0);
 const usable=prior.filter(bar=>!bar.volumeBasisPending&&comparable(current,bar));
 const basisPending=!!current.volumeBasisPending || usable.length<5 && usable.length<prior.length;
 const ratio=!basisPending && Number.isFinite(current.volume) && current.volume>0 && usable.length>=5
  ?current.volume/(usable.reduce((sum,bar)=>sum+bar.volume,0)/usable.length):null;
 return {ratio,basisPending,count:usable.length};
}
