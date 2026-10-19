import {persistedHistory} from './v2-data';
export const HISTORY_VERSION='v2-persisted-corporate-actions';
export async function historyView(id:string,_force:boolean,_fm?:unknown){return persistedHistory(id)}
