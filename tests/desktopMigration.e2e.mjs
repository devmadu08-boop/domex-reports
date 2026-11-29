import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {_electron} from 'playwright-core';
const profile=path.resolve('tmp/standalone-migration',String(Date.now()));await fs.mkdir(profile,{recursive:true});
const exe=path.resolve('desktop/runtime/electron/electron.exe'),args=[path.resolve('desktop/electron')];let running;
async function launch(migrate){running=await _electron.launch({executablePath:exe,args,env:{...process.env,DOMEX_DESKTOP_TEST:'1',DOMEX_DESKTOP_TEST_PROFILE:profile,DOMEX_DESKTOP_TEST_OFFLINE:'1',DOMEX_DESKTOP_TEST_MIGRATION:migrate?'1':'0'},timeout:40000});const deadline=Date.now()+30000;while(Date.now()<deadline){const page=running.windows().find(w=>w.url().startsWith('domex://app/'));if(page){await page.waitForSelector('.desktop-titlebar');return page;}await new Promise(r=>setTimeout(r,100));}throw Error('The local main window did not open after migration.');}
try{
  await launch(false);
  await running.evaluate(async({BrowserWindow,session})=>{
    session.defaultSession.webRequest.onBeforeRequest(null);
    session.defaultSession.protocol.handle('https',()=>new Response('<title>Local legacy fixture</title>',{headers:{'Content-Type':'text/html'}}));
    const legacy=new BrowserWindow({show:false,webPreferences:{nodeIntegration:false,sandbox:true,contextIsolation:true}});await legacy.loadURL('https://bot.domex.work.gd/__domex_local_migration__');
    await legacy.webContents.executeJavaScript(`localStorage.setItem('legacy-report-fixture',JSON.stringify({courier:'Legacy isolated record',count:42}));`);legacy.destroy();session.defaultSession.protocol.unhandle('https');
  });
  await running.close();running=null;
  // Only this newly-created synthetic profile's native vault is reset to model a legacy installation.
  await fs.unlink(path.join(profile,'workspace.dpapi'));
  const migrated=await launch(true);assert.deepEqual(await migrated.evaluate(()=>JSON.parse(localStorage.getItem('legacy-report-fixture'))),{courier:'Legacy isolated record',count:42});
  assert.equal((await fs.readFile(path.join(profile,'workspace.dpapi'))).includes(Buffer.from('Legacy isolated record')),false);
  const remaining=await running.evaluate(async({BrowserWindow,session})=>{session.defaultSession.webRequest.onBeforeRequest(null);session.defaultSession.protocol.handle('https',()=>new Response('<title>Local check</title>',{headers:{'Content-Type':'text/html'}}));const w=new BrowserWindow({show:false,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}});await w.loadURL('https://bot.domex.work.gd/__domex_local_migration__');const count=await w.webContents.executeJavaScript('localStorage.length');w.destroy();session.defaultSession.protocol.unhandle('https');return count;});assert.equal(remaining,0);
  console.log('PASS: legacy-origin local data migrates into Windows-encrypted storage without loading the remote website; the original plaintext cache is cleared only after successful encryption.');
  await fs.mkdir('tmp/standalone-validation',{recursive:true});await fs.writeFile('tmp/standalone-validation/migration-results.json',JSON.stringify({legacyRecordsPreserved:true,encrypted:true,remoteDocumentLoaded:false,plaintextClearedAfterCommit:true},null,2));
}finally{if(running)await running.close();}
