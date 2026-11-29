// Uses one disposable, uniquely named test branch; never reads or writes business branches.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import {createServer} from 'vite';
process.env.VITE_DESKTOP='true';
class Storage{constructor(){this.map=new Map();}get length(){return this.map.size;}key(i){return [...this.map.keys()][i]??null;}getItem(k){return this.map.get(String(k))??null;}setItem(k,v){this.map.set(String(k),String(v));}removeItem(k){this.map.delete(String(k));}}
globalThis.localStorage=new Storage();globalThis.sessionStorage=new Storage();globalThis.window=new EventTarget();window.domexDesktop={version:'test'};window.localStorage=localStorage;window.location={protocol:'https:',hostname:'bot.domex.work.gd',href:'https://bot.domex.work.gd/'};Object.defineProperty(globalThis,'navigator',{value:{onLine:true,userAgent:'DOMEX isolated sync validation'},configurable:true});
const branch='desktop-validation-'+crypto.randomUUID(),database='https://domexrep-e30c4-default-rtdb.firebaseio.com';
const vite=await createServer({server:{watch:{ignored:['**/tmp/**','**/desktop/**']}}});
let token,app,db,cloudPath,completed=false;
const timeout=p=>Promise.race([p,new Promise((_,reject)=>{const timer=setTimeout(()=>reject(Error('Cloud validation timed out.')),25000);timer.unref();})]);
try{
  const firebase=await vite.ssrLoadModule('/src/services/firebase.js');app=firebase.firebaseApp;db=firebase.realtimeDb;
  const auth=await vite.ssrLoadModule('/src/services/authService.js');await timeout(auth.ensureFirebaseAuthForSession());token=await firebase.firebaseAuth.currentUser.getIdToken();
  const store=await vite.ssrLoadModule('/src/services/reportStorage.js'),sync=await vite.ssrLoadModule('/src/services/cloudSync.js'),desktop=await vite.ssrLoadModule('/src/services/desktopSync.js');
  assert.equal(store.getUsers().find(u=>u.branchName==='madu').password,'','Desktop bundle must not contain the legacy default administrator password.');
  store.setActiveBranch(branch);const date='2026-11-29',row=(id,delivery)=>({id,courierName:'Isolated '+id,onRouteCount:'20',deliveryCount:String(delivery),deliveryPercent:String(delivery*5)});
  store.restoreBackupData({reports:{[date]:{courierRows:[row('a',10)]}},courierNames:['Isolated a'],settings:{branchName:branch,autoWeeklyBackup:false},users:[]},{silent:true});
  let acceptRemote=true;desktop.registerDesktopReceiver(snapshot=>{if(!acceptRemote)return false;store.restoreBackupData(snapshot,{silent:true});return true;});
  let first;for(let attempt=0;attempt<4;attempt++){first=await timeout(sync.syncLocalSnapshotWithRecovery('desktop-validation','fixture-a'));if(!first.queued)break;console.log('Cloud connection retry:',first.queueError);await new Promise(r=>setTimeout(r,2000));}assert.equal(first.queued,false,first.queueError);
  cloudPath='reportSystems/domexDailyCourier_'+branch;
  const {ref,get,set}=await import('firebase/database');let remote=(await get(ref(db,cloudPath))).val();
  remote.snapshot.reports[date].courierRows.push(row('b',11));remote.snapshot.sourceClientId='fixture-b';remote.snapshot.cloudUpdatedAt=new Date(Date.now()+1000).toISOString();await set(ref(db,cloudPath),remote);
  store.saveReportType(date,'courierRows',[row('a',10),row('c',12)]);
  acceptRemote=false;const merging=await timeout(sync.syncLocalSnapshotWithRecovery('desktop-validation','fixture-a'));assert.equal(merging.desktopReconcilePending,true);assert.deepEqual(desktop.getDesktopSyncState().conflicts,[]);
  store.saveReportType(date,'courierRows',[row('a',13),row('c',12)]);acceptRemote=true;
  const merged=await timeout(sync.syncLocalSnapshotWithRecovery('desktop-validation','fixture-a'));assert.equal(merged.queued,false,merged.queueError||JSON.stringify(desktop.getDesktopSyncState()));assert.equal(store.getReportByDate(date).courierRows.length,3);
  const local=store.getReportByDate(date).courierRows.map(r=>r.id==='a'?row('a',14):r);store.saveReportType(date,'courierRows',local);
  remote=(await get(ref(db,cloudPath))).val();remote.snapshot.reports[date].courierRows=remote.snapshot.reports[date].courierRows.map(r=>r.id==='a'?row('a',15):r);remote.snapshot.cloudUpdatedAt=new Date(Date.now()+2000).toISOString();remote.snapshot.sourceClientId='fixture-b';await set(ref(db,cloudPath),remote);
  const conflict=await timeout(sync.syncLocalSnapshotWithRecovery('desktop-validation','fixture-a'));assert.equal(conflict.queued,true);assert.ok(desktop.getDesktopSyncState().conflicts.length);
  assert.equal((await get(ref(db,cloudPath))).val().snapshot.reports[date].courierRows.find(r=>r.id==='a').deliveryCount,'15');
  await timeout(desktop.resolveDesktopConflict('local'));const resolved=(await get(ref(db,cloudPath))).val().snapshot.reports[date].courierRows;assert.equal(resolved.find(r=>r.id==='a').deliveryCount,'14');assert.equal(resolved.length,3);
  completed=true;console.log('PASS: real Firebase connectivity, two-device merge, stable IDs, conflict rejection and explicit resolution in an isolated test branch.');
}finally{
  if(token){assert.match(branch,/^desktop-validation-[0-9a-f-]{36}$/);const cleanup=await fetch(database+'/reportSystems/domexDailyCourier_'+branch+'.json?auth='+encodeURIComponent(token),{method:'DELETE',signal:AbortSignal.timeout(12000)});if(!cleanup.ok)throw Error('The isolated validation branch could not be cleaned up.');console.log('Isolated cloud validation data removed.');}
  if(app){const {deleteApp}=await import('firebase/app');await deleteApp(app);}await vite.close();
  if(completed){await fs.mkdir('tmp/standalone-validation',{recursive:true});await fs.writeFile('tmp/standalone-validation/cloud-results.json',JSON.stringify({realFirebase:true,twoDeviceMerge:true,conflictsBlocked:true,explicitResolution:true,syntheticDataCleaned:true},null,2));}
}
if(completed)process.exit(0);
