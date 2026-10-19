/** OFFLINE PLANNING ONLY. Not imported by Worker, API routes or build config.
 * No network, DB, credentials, filesystem or deployment side effects.
 * A locally valid plan is NOT proof of platform permissions or readiness.
 */
export const PHASE2A_BASE = '7c26f0f416e6831e0ae0adea7d72bf3c76dd0d73';
export const EXISTING_SITES = Object.freeze({
 locked:'appgprj_6ac832f53dc48191aba115ae4ad6a064',
 source:'appgprj_6ac7d3e5dd448191a733e606cae4b7b2',
 originalUnlocked:'appgprj_6ac4c4cf8bf88191beb5fb66d10c8dbe',
 originalLocked:'appgprj_6ac4ce098c108191b1f50556d00c17e7',
});
export interface IsolatedLockedPlan {
 baseCommit:string;
 identity:'premium-locked';
 mode:'locked';
 purpose:'isolated-synthetic-acceptance';
 targetSiteId:string|null;
 audience:'owner-private';
 membership:{authority:'isolated-synthetic';productionReuse:false};
 storage:{binding:'DB';isolated:true;syntheticOnly:true;productionDatabaseShared:false};
 network:{productionSourceEnabled:false;providerFetchEnabled:false;sourceSiteId:string;authorizedClientSiteIds:readonly string[]};
 session:{hostOnly:true;secure:true;httpOnly:true;sameSite:'Strict';csrf:'exact-origin';browserCrossOriginRpc:false};
 operations:{writer:false;cron:false;sync:false;remoteMigration:false};
}
export const ISOLATED_LOCKED_PLAN:IsolatedLockedPlan=Object.freeze({
 baseCommit:PHASE2A_BASE,identity:'premium-locked',mode:'locked',purpose:'isolated-synthetic-acceptance',
 targetSiteId:null,audience:'owner-private',
 membership:{authority:'isolated-synthetic',productionReuse:false},
 storage:{binding:'DB',isolated:true,syntheticOnly:true,productionDatabaseShared:false},
 network:{productionSourceEnabled:false,providerFetchEnabled:false,sourceSiteId:EXISTING_SITES.source,authorizedClientSiteIds:[]},
 session:{hostOnly:true,secure:true,httpOnly:true,sameSite:'Strict',csrf:'exact-origin',browserCrossOriginRpc:false},
 operations:{writer:false,cron:false,sync:false,remoteMigration:false},
} as const);

/** Accept unknown input so malformed/local plans fail closed rather than throw.
 * Results contain error codes only, never echo input values or credentials.
 */
export function inspectIsolatedPlan(input:unknown){
 const errors:string[]=[];
 const fail=(ok:unknown,code:string)=>{if(!ok)errors.push(code);};
 const p=input as IsolatedLockedPlan|undefined;
 fail(p?.baseCommit===PHASE2A_BASE,'BASELINE_MISMATCH');
 fail(p?.identity==='premium-locked'&&p?.mode==='locked','LOCKED_IDENTITY_REQUIRED');
 fail(p?.purpose==='isolated-synthetic-acceptance','ISOLATED_PURPOSE_REQUIRED');
 fail(p?.targetSiteId===null||typeof p?.targetSiteId==='string'&&p.targetSiteId.trim()===p.targetSiteId&&p.targetSiteId.length>0,'TARGET_INVALID');
 fail(!Object.values(EXISTING_SITES).some(id=>id===p?.targetSiteId),'EXISTING_SITE_FORBIDDEN');
 fail(p?.audience==='owner-private','PRIVATE_AUDIENCE_REQUIRED');
 fail(p?.membership?.authority==='isolated-synthetic'&&p?.membership?.productionReuse===false,'PRODUCTION_MEMBERSHIP_FORBIDDEN');
 fail(p?.storage?.binding==='DB'&&p?.storage?.isolated===true&&p?.storage?.syntheticOnly===true&&p?.storage?.productionDatabaseShared===false,'ISOLATED_STORAGE_REQUIRED');
 fail(p?.network?.productionSourceEnabled===false&&p?.network?.providerFetchEnabled===false,'PRODUCTION_EGRESS_FORBIDDEN');
 fail(p?.network?.sourceSiteId===EXISTING_SITES.source,'SOURCE_IDENTITY_MISMATCH');
 fail(Array.isArray(p?.network?.authorizedClientSiteIds)&&p.network.authorizedClientSiteIds.length===0,'SOURCE_GRANT_NOT_AUTHORIZED');
 fail(p?.session?.hostOnly===true&&p?.session?.secure===true&&p?.session?.httpOnly===true&&p?.session?.sameSite==='Strict','HOST_ONLY_SECURE_SESSION_REQUIRED');
 fail(p?.session?.csrf==='exact-origin'&&p?.session?.browserCrossOriginRpc===false,'SAME_ORIGIN_BFF_REQUIRED');
 fail(p?.operations?.writer===false&&p?.operations?.cron===false&&p?.operations?.sync===false&&p?.operations?.remoteMigration===false,'REMOTE_OPERATIONS_FORBIDDEN');
 return {
  offlinePlanValid:errors.length===0,errors,
  // Deliberately cannot be set true by a caller-provided boolean/evidence JSON.
  deploymentReady:false as const,phase2CEligible:false as const,
  platformChecksRequired:['SITES_PUBLISH_PERMISSION','NEW_TARGET_ID_AND_PRIVATE_ACCESS','ISOLATED_STORAGE_BINDING','NO_PRODUCTION_EGRESS_ARTIFACT'] as const,
  productionMembershipReuse:'unverified' as const,
  productionSourceAuthorization:'not-granted' as const,
 };
}

/** Pure proposal for later Source review. Does not issue or verify credentials,
 * create a grant, alter the existing Source or broaden its old Locked allowlist.
 * Site IDs are opaque values copied from platform responses, not synthesized.
 */
export function proposeExactSourceReaderGrant(approvedNewSiteId:string,requestingSiteId:string){
 if(!approvedNewSiteId||approvedNewSiteId.trim()!==approvedNewSiteId||
    Object.values(EXISTING_SITES).some(id=>id===approvedNewSiteId)||requestingSiteId!==approvedNewSiteId)
  throw Error('EXACT_NEW_CLIENT_ID_REQUIRED');
 return {status:'proposal-only' as const,enabled:false as const,clientSiteId:approvedNewSiteId,
  sourceSiteId:EXISTING_SITES.source,
  scopes:['read:published-market','read:validated-intraday','read:validated-fundamentals'] as const,
  forbiddenScopes:['membership','admin','writer','export','scheduler'] as const,
  requires:['per-client-server-credential','dispatch-access','method-path-body-signature','audience-expiry-nonce-check','source-owner-approval'] as const};
}
