/** Public disclosure is limited to a closed set of UI modes. No member object or service config. */
export function modeResponse(mode:'unlocked'|'unauthorized'|'trial'|'member'|'admin'){
 return Response.json({mode},{headers:{'Cache-Control':'private, no-store'}});
}
