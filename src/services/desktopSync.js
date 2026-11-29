// The desktop uses the existing Firebase records, not a second report database.
import {mergeDesktopSnapshots,stableDesktopJson} from '../../shared/desktopMerge.js';
let current={pending:false,conflicts:[]},resolver=null,receiver=null;
export const isDesktop=()=>Boolean(globalThis.window?.domexDesktop);
export function getDesktopSyncState(){return current;}
export function setDesktopSyncState(value){current=value;globalThis.window?.dispatchEvent(new Event('domex-sync-state'));}
export function registerDesktopReceiver(fn){receiver=fn;return()=>{if(receiver===fn)receiver=null;};}
export function receiveDesktopSnapshot(snapshot){return receiver?receiver(snapshot):false;}
export function setDesktopResolver(fn){resolver=fn;}
export async function resolveDesktopConflict(choice){if(!['local','remote'].includes(choice)||!resolver)throw Error('The conflict must be refreshed before resolving.');return resolver(choice);}
export const mergeSnapshots=mergeDesktopSnapshots;
export const desktopBaseKey=branch=>'domex-desktop-cloud-base::'+String(branch).trim().toLowerCase();
export function rememberDesktopBase(snapshot,branch){if(isDesktop())localStorage.setItem(desktopBaseKey(branch),JSON.stringify(snapshot));}
export function readDesktopBase(branch){try{return JSON.parse(localStorage.getItem(desktopBaseKey(branch))||'null');}catch{return null;}}
export function desktopBusiness(snapshot){const {restoredAt,...settings}=snapshot?.settings||{};return {reports:snapshot?.reports||{},courierNames:snapshot?.courierNames||[],settings};}
export const sameDesktopData=(a,b)=>stableDesktopJson(desktopBusiness(a))===stableDesktopJson(desktopBusiness(b));
