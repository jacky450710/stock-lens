import {updateStatus} from '@/lib/premium-data-update';
export async function GET(){return Response.json(await updateStatus(),{headers:{'Cache-Control':'no-store'}})}
