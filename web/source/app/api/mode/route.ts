import {locked} from '@/lib/site-mode';
import {modeResponse} from '@/lib/mode-response';

export async function GET(){
 return modeResponse(locked()?'unauthorized':'unlocked');
}
