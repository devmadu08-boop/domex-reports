import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {_electron} from 'playwright-core';
const folder=path.resolve('tmp/standalone-e2e',String(Date.now())),profile=path.join(folder,'profile'),artifacts=path.join(folder,'artifacts');await fs.mkdir(artifacts,{recursive:true});
const parts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Colombo',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(p=>[p.type,p.value]));
const date=parts.year+'-'+parts.month+'-'+parts.day,branch='desktop-fixture';
const seed=path.join(folder,'seed.json');
if(!await fs.stat(path.join(profile,'workspace.dpapi')).catch(()=>null))await fs.writeFile(seed,JSON.stringify({
  'daily-courier-report-system-session-v1':JSON.stringify({branchName:branch,userId:branch,role:'branch',authProvider:'password',loggedAt:new Date().toISOString()}),
  ['daily-courier-report-system-settings-v1::'+branch]:JSON.stringify({branchName:'Desktop fixture',autoWeeklyBackup:false,courierAutoSendEnabled:false}),
  ['daily-courier-report-system-v1::'+branch]:JSON.stringify({}),
}));
const executable=process.env.DOMEX_DESKTOP_TEST_EXECUTABLE||path.resolve('desktop/runtime/electron/electron.exe');
const args=process.env.DOMEX_DESKTOP_TEST_EXECUTABLE?[]:[path.resolve('desktop/electron')];
let electron;
async function launch(){electron=await _electron.launch({executablePath:executable,args,env:{...process.env,DOMEX_DESKTOP_TEST:'1',DOMEX_DESKTOP_TEST_PROFILE:profile,DOMEX_DESKTOP_TEST_SEED:seed,DOMEX_DESKTOP_TEST_OFFLINE:'1'},timeout:45000});const page=await electron.firstWindow();await page.waitForSelector('.desktop-titlebar',{timeout:30000});return page;}
try{
  const page=await launch();await electron.context().setOffline(true);const errors=[];page.on('pageerror',error=>errors.push(error.message));
  assert.match(page.url(),/^domex:\/\/app\//);assert.equal(await page.evaluate(()=>typeof window.require),'undefined');
  await page.goto('domex://app/courier/');
  await page.getByPlaceholder('Type or select courier name').fill('Offline Desktop Fixture');
  for(const [label,value]of [['On Route Count','20'],['Delivery Count','17'],['Resend Count','3'],['Pickup Count','2']])await page.getByLabel(label,{exact:true}).fill(value);
  await page.getByRole('button',{name:'Add Courier Row',exact:true}).click();
  let reports=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)), 'daily-courier-report-system-v1::'+branch);
  const row=reports[date].courierRows.find(r=>r.courierName==='Offline Desktop Fixture');assert.equal(row.deliveryPercent,'85.00');
  await page.getByRole('button',{name:'Edit courier row',exact:true}).filter({visible:true}).first().click();await page.getByLabel('Delivery Count',{exact:true}).fill('18');await page.getByRole('button',{name:'Save Row',exact:true}).click();
  reports=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),'daily-courier-report-system-v1::'+branch);assert.equal(reports[date].courierRows[0].id,row.id);assert.equal(reports[date].courierRows[0].deliveryPercent,'90.00');assert.equal(reports[date].courierRows.length,1);
  await page.goto('domex://app/operations/');
  for(const [label,value]of [['Inward','40'],['Same Day %','60'],['1St day %','30'],['Outward','25'],['M/Route Count','1'],['Target','50']])await page.getByLabel(label,{exact:true}).fill(value);
  await page.keyboard.press('Control+s');
  reports=await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),'daily-courier-report-system-v1::'+branch);assert.equal(reports[date].operation.achievement,'50.00');
  await page.getByRole('button',{name:'Maximize',exact:true}).click();assert.equal(await electron.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].isMaximized()),true);await page.getByRole('button',{name:'Restore window',exact:true}).click();
  await page.getByRole('button',{name:'Minimize',exact:true}).click();assert.equal(await electron.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].isMinimized()),true);await electron.evaluate(({BrowserWindow})=>{const w=BrowserWindow.getAllWindows()[0];w.restore();w.show();});
  await page.getByRole('button',{name:'Desktop settings',exact:true}).click();await page.getByRole('dialog',{name:'Desktop settings'}).waitFor();assert.equal((await page.evaluate(()=>window.domexDesktop.info())).encryption,true);await page.getByRole('button',{name:'Close desktop settings',exact:true}).click();
  await electron.evaluate(({session},out)=>{globalThis.exported=[];session.defaultSession.on('will-download',(_e,item)=>{const file=out+'/'+item.getFilename().replace(/[\\/]/g,'_');item.setSavePath(file);item.on('done',(_ev,result)=>{if(result==='completed')globalThis.exported.push(file);});});},artifacts);
  await page.goto('domex://app/reports/');
  const courier=page.locator('.export-glass-card').filter({has:page.getByText('Courier Performance',{exact:true})});
  await courier.getByRole('button',{name:'Report Actions',exact:true}).click();await courier.getByRole('button',{name:'PDF',exact:true}).click();
  await page.waitForFunction(()=>!document.body.innerText.includes('Exporting...')).catch(()=>{});
  await electron.evaluate(async()=>{for(let i=0;i<100&&!globalThis.exported.some(f=>f.endsWith('.pdf'));i++)await new Promise(r=>setTimeout(r,100));});
  await courier.getByRole('button',{name:'Report Actions',exact:true}).click();await courier.getByRole('button',{name:'PNG',exact:true}).click();
  await electron.evaluate(async()=>{for(let i=0;i<100&&!globalThis.exported.some(f=>f.endsWith('.png'));i++)await new Promise(r=>setTimeout(r,100));});
  const exported=await electron.evaluate(()=>globalThis.exported);assert.ok(exported.some(f=>f.endsWith('.pdf')),'PDF export reaches a real downloaded file');assert.ok(exported.some(f=>f.endsWith('.png')),'PNG export reaches a real downloaded file');
  await courier.getByRole('button',{name:'Report Actions',exact:true}).click();await courier.getByRole('button',{name:'CSV',exact:true}).click();await electron.evaluate(async()=>{for(let i=0;i<100&&!globalThis.exported.some(f=>f.endsWith('.csv'));i++)await new Promise(r=>setTimeout(r,100));});assert.ok((await electron.evaluate(()=>globalThis.exported)).some(f=>f.endsWith('.csv')));
  for(const file of exported){const bytes=await fs.readFile(file);assert.ok(bytes.length>1000);if(file.endsWith('.pdf'))assert.equal(bytes.subarray(0,4).toString(),'%PDF');if(file.endsWith('.png'))assert.equal(bytes.readUInt32BE(16)>0,true);}
  const printed=await electron.evaluate(async({BrowserWindow})=>{const bytes=await BrowserWindow.getAllWindows()[0].webContents.printToPDF({printBackground:true});return bytes.toString('base64');});await fs.writeFile(path.join(artifacts,'native-print.pdf'),Buffer.from(printed,'base64'));
  await electron.evaluate(({dialog,BrowserWindow,app},out)=>{globalThis.printCalls=0;const hook=w=>{w.webContents.print=(_opts,cb)=>{globalThis.printCalls++;cb(true);};};BrowserWindow.getAllWindows().forEach(hook);app.on('browser-window-created',(_event,w)=>hook(w));dialog.showSaveDialog=async()=>({canceled:false,filePath:out+'/native.xlsx'});},artifacts);
  assert.equal((await page.evaluate(()=>window.pywebview.api.export_sheet([['DOMEX'],['Date','KM'],['Fixture',50]],'fixture.xlsx'))).message.includes('saved'),true);
  await page.evaluate(()=>window.domexDesktop.print());await page.evaluate(()=>window.domexDesktop.printHtml('<h1>Fixture receipt</h1>'));assert.equal(await electron.evaluate(()=>globalThis.printCalls),2);
  await electron.evaluate(({dialog},out)=>{dialog.showSaveDialog=async()=>({canceled:false,filePath:out+'/backup.dpapi'});dialog.showOpenDialog=async()=>({canceled:false,filePaths:[out+'/backup.dpapi']});dialog.showMessageBox=async()=>({response:1});},artifacts);
  await page.evaluate(()=>window.domexDesktop.backup());await page.evaluate(()=>localStorage.setItem('fixture-after-backup','keep-me'));
  const restoredPage=page.waitForEvent('domcontentloaded');await page.evaluate(()=>{window.domexDesktop.restore().catch(()=>{});});await restoredPage;await page.waitForSelector('.desktop-titlebar');assert.equal(await page.evaluate(()=>window.domexDesktopRestorePending),true);assert.equal(await page.evaluate(()=>localStorage.getItem('fixture-after-backup')),null);
  const discarded=page.waitForEvent('domcontentloaded');await page.evaluate(()=>{window.domexDesktop.restoreDecision('discard').catch(()=>{});});await discarded;await page.waitForSelector('.desktop-titlebar');assert.equal(await page.evaluate(()=>localStorage.getItem('fixture-after-backup')),'keep-me');
  await page.screenshot({path:path.join(artifacts,'desktop-reports.png'),fullPage:true});
  const cipher=await fs.readFile(path.join(profile,'workspace.dpapi'));assert.equal(cipher.includes(Buffer.from('Offline Desktop Fixture')),false);assert.equal(cipher.includes(Buffer.from('deliveryPercent')),false);
  await page.goto('domex://app/courier/');await page.getByPlaceholder('Type or select courier name').fill('Recover unsaved fixture');
  await electron.close();electron=null;
  const restarted=await launch();await restarted.goto('domex://app/courier/');assert.equal(await restarted.getByPlaceholder('Type or select courier name').inputValue(),'Recover unsaved fixture');await restarted.goto('domex://app/reports/');await restarted.getByText('Offline Desktop Fixture',{exact:true}).first().waitFor();
  const restored=await restarted.evaluate(key=>JSON.parse(localStorage.getItem(key)),'daily-courier-report-system-v1::'+branch);assert.equal(restored[date].courierRows.find(r=>r.id===row.id).deliveryPercent,'90.00');
  // Even a renderer forcibly navigated by a test debugger cannot use IPC off the local app origin.
  await electron.evaluate(async({BrowserWindow})=>{await BrowserWindow.getAllWindows()[0].loadURL('data:text/html,<title>Untrusted test</title>');});
  const rejected=await restarted.evaluate(()=>window.domexDesktop.info().then(()=>false,error=>error.message.includes('Untrusted desktop request')));assert.equal(rejected,true);
  await electron.evaluate(async({BrowserWindow})=>BrowserWindow.getAllWindows()[0].loadURL('domex://app/dashboard/'));await restarted.waitForSelector('.desktop-titlebar');
  const closed=electron.waitForEvent('close');await restarted.getByRole('button',{name:'Close application',exact:true}).click();await closed;electron=null;
  assert.deepEqual(errors,[]);
  await fs.writeFile(path.join(artifacts,'test-results.json'),JSON.stringify({localAssets:true,offlineCourier:true,reportEditing:true,offlineOperation:true,calculation:'90.00%',windowControls:true,pdfExport:true,pngExport:true,csvExport:true,nativeXlsx:true,nativePrintPdf:true,nativePrintInvocation:true,encryptedCache:true,backupRestoreReview:true,restartPreservesData:true,unsavedDraftRecovery:true,untrustedIpcRejected:true},null,2));
  console.log('PASS: standalone local assets, offline report creation, calculations, native controls, PDF/PNG export, print rendering, Windows encryption, restart persistence, untrusted IPC rejection.');
  await fs.writeFile('tmp/standalone-e2e/latest.json',JSON.stringify({profile,artifacts},null,2));
}finally{if(electron)await electron.close();}
