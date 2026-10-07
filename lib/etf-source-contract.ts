// Full-report endpoints only. Product marketing/top-ten tables are not report contracts.
export const issuerContracts:Record<string,{host:string;path:RegExp}>={
 ezmoney:{host:'www.ezmoney.com.tw',path:/^\/ETF\/Transaction\/GetPCF$/},
 capital:{host:'www.capitalfund.com.tw',path:/^\/CFWeb\/api\/etf\/buyback$/},
 nomura:{host:'www.nomurafunds.com.tw',path:/^\/API\/ETFAPI\/api\/Fund\/GetFundAssets$/},
 fubon:{host:'websys.fsit.com.tw',path:/^\/FubonETF\/(?:Fund|Trade)\/Assets\.aspx$/},
 allianz:{host:'etf.allianzgi.com.tw',path:/^\/etf-info\/E\d+$/},
 fhtrust:{host:'www.fhtrust.com.tw',path:/^\/api\/assetsExcel\/ETF\d+\/\d{8}$/},
 ab:{host:'webapi.alliancebernstein.com',path:/^\/v2\/funds\/tw\/zh-tw\/investor\/TW[A-Z0-9]+\/xls$/},
 ctbc:{host:'www.ctbcinvestments.com',path:/^\/Etf\/\d+\/Combination$/},
 yuanta:{host:'www.yuantaetfs.com',path:/^\/product\/detail\/00\d+[A-Z]?\/ratio$/},
 cathay:{host:'cwapi.cathaysite.com.tw',path:/^\/api\/ETF\/(?:GetETFDetailStockList|DownloadETFWeightExcel)$/},
 morgan:{host:'am.jpmorgan.com',path:/^\/content\/dam\/jpm-am-aem\/asiapacific\/tw\/zh\/regulatory\/etf-supplement\/jpm_apac_tw_etf_pcf_updates_00\d+[A-Z]?_TW[A-Z0-9]+\.xlsx$/},
};
export function officialContractValid(adapter:string,source:string,code:string){
 try{const u=new URL(source);if(adapter==='yuanta'&&u.origin==='https://etfapi.yuantaetfs.com'&&u.pathname==='/ectranslation/api/bridge')return u.searchParams.get('APIType')==='ETFAPI'&&u.searchParams.get('FuncId')==='PCF/Daily'&&u.searchParams.get('ticker')===code;const c=issuerContracts[adapter];if(!c||u.protocol!=='https:'||u.hostname!==c.host||!c.path.test(u.pathname))return false;
 if(adapter==='fubon')return u.searchParams.get('stkId')===code;
 if(adapter==='yuanta')return u.pathname.includes('/'+code+'/');
 if(adapter==='morgan')return u.pathname.includes('_'+code+'_');
 // Body-routed APIs carry the verified fund code in the canonical source URI.
 return u.searchParams.get('stockLensEtf')===code;
 }catch{return false}
}
