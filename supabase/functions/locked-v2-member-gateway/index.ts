// Stock Lens Locked V2 isolated membership gateway.
// This version intentionally FAILS CLOSED until a trusted service identity,
// nonce store, and PostgreSQL adapter are configured. No member data is exposed.
const json = (body: unknown, status=200) => new Response(JSON.stringify(body), {
  status, headers: {"content-type":"application/json; charset=utf-8","cache-control":"no-store"}
});
Deno.serve(async(req)=>{
  if(req.method!=="POST") return json({error:"METHOD_NOT_ALLOWED"},405);
  const site=req.headers.get("x-stock-lens-site")??"";
  const timestamp=Number(req.headers.get("x-stock-lens-time"));
  const nonce=req.headers.get("x-stock-lens-nonce")??"";
  const signature=req.headers.get("x-stock-lens-signature")??"";
  const expectedSite=Deno.env.get("LOCKED_V2_SITE_ID")??"";
  const secret=Deno.env.get("LOCKED_V2_GATEWAY_SECRET")??"";
  if(!expectedSite||!secret||secret.length<32) return json({error:"SERVICE_UNAVAILABLE"},503);
  if(site!==expectedSite||!Number.isSafeInteger(timestamp)||Math.abs(Date.now()-timestamp)>60000||
      !/^[0-9a-f-]{36}$/i.test(nonce)|| !/^[0-9a-f]{64}$/i.test(signature))
      return json({error:"UNAUTHORIZED"},401);
  const body=await req.text();
  if(body.length>32768) return json({error:"PAYLOAD_TOO_LARGE"},413);
  const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),
    {name:"HMAC",hash:"SHA-256"},false,["verify"]);
  const bytes=Uint8Array.from(signature.match(/../g)??[],h=>parseInt(h,16));
  const message=`${site}\n${timestamp}\n${nonce}\n${body}`;
  if(!await crypto.subtle.verify("HMAC",key,bytes,new TextEncoder().encode(message)))
    return json({error:"UNAUTHORIZED"},401);
  // Authenticated transport is not enough. A persistent nonce check and
  // server-only DB adapter are mandatory before enabling any operation.
  // No operation or member query is authorized by this deployment.
  return json({error:"MEMBERSHIP_NOT_ENABLED"},503);
});
