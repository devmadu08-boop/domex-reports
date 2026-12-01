const {app,BrowserWindow,Menu,ipcMain,dialog,shell,protocol,session,net,safeStorage,Notification,Tray,screen}=require('electron');
const fs=require('node:fs'),path=require('node:path'),{spawn}=require('node:child_process');
const {Vault}=require('./vault.cjs');
const {createDeliveredArchive}=require('./deliveredArchive.cjs');
const crypto=require('node:crypto');
const {ORIGIN,BACKEND,trustedUrl,createResponse}=require('./localProtocol.cjs');
const {makeWorkbook}=require('./workbook.cjs');
const {createUpdater}=require('./updates.cjs');
const {createAuthentication}=require('./authentication.cjs');
const VERSION=require('./package.json').version;
const testMode=process.env.DOMEX_DESKTOP_TEST==='1',smoke=process.argv.includes('--smoke-test'),interaction=process.argv.includes('--interaction-test');
const data=testMode?process.env.DOMEX_DESKTOP_TEST_PROFILE:smoke||interaction?path.join(app.getPath('appData'),'DOMEX Daily Report Tests',smoke?'Smoke':'Interaction'):path.join(app.getPath('appData'),'DOMEX Workspace Desktop','Profile');
if(!data||!path.isAbsolute(data))throw Error('Invalid desktop profile directory.');
fs.mkdirSync(data,{recursive:true});app.setPath('userData',data);
protocol.registerSchemesAsPrivileged([{scheme:'domex',privileges:{standard:true,secure:true,supportFetchAPI:true,corsEnabled:true,stream:true}}]);
let window,splash,tray,vault,state,updater,archive,quitting=false,starting=true;
const icon=path.join(__dirname,'frontend','desktop-icon.ico');
const root=path.join(__dirname,'frontend');
function log(text){const file=path.join(data,'desktop.log');if(fs.existsSync(file)&&fs.statSync(file).size>1000000)fs.renameSync(file,file+'.previous');fs.appendFileSync(file,new Date().toISOString()+' '+text+'\n');}
function save(transform){const next=transform(state);vault.write(next);state=next;}
function trusted(event){if(!window||event.sender!==window.webContents||event.senderFrame!==window.webContents.mainFrame||!trustedUrl(event.senderFrame.url))throw Error('Untrusted desktop request was rejected.');}
function show(){if(!window)return;if(window.isMinimized())window.restore();window.show();window.focus();}
function tellState(){if(window&&!window.isDestroyed())window.webContents.send('desktop:window-state',{maximized:window.isMaximized()});}
function notify(title,body){if(Notification.isSupported())new Notification({title:String(title).slice(0,100),body:String(body).slice(0,500),icon}).show();}
async function migrateLegacy(){
  if(fs.existsSync(vault.file)||(testMode&&process.env.DOMEX_DESKTOP_TEST_MIGRATION!=='1')||smoke||interaction)return;
  // A bundled empty document is served under the legacy origin solely to migrate its local cache.
  // No remote website document is requested or executed.
  session.defaultSession.protocol.handle('https',request=>request.url===BACKEND+'/__domex_local_migration__'?new Response('<!doctype html><title>Local data migration</title>',{headers:{'Content-Type':'text/html','Content-Security-Policy':"default-src 'none'"}}):net.fetch(request,{bypassCustomProtocolHandlers:true}));
  const migration=new BrowserWindow({show:false,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}});
  try{await migration.loadURL(BACKEND+'/__domex_local_migration__');const values=await migration.webContents.executeJavaScript('Object.fromEntries(Object.keys(localStorage).map(k=>[k,localStorage.getItem(k)]))');if(Object.keys(values).length){vault.write({values,settings:{},accounts:{}});await migration.webContents.executeJavaScript('localStorage.clear()');}}
  finally{migration.destroy();session.defaultSession.protocol.unhandle('https');}
}
function handle(channel,fn){ipcMain.handle(channel,async(event,...args)=>{trusted(event);return fn(...args);});}
async function offerExportOpen(file){
  if(!file||!window||window.isDestroyed()||!/^\.(pdf|png|jpg|jpeg|csv|xls|xlsx|json)$/i.test(path.extname(file))) return;
  const result=await dialog.showMessageBox(window,{type:'question',buttons:['Close','Open file'],defaultId:0,cancelId:0,
    message:'Export saved',detail:path.basename(file)+' — Open the exported file?'});
  if(result.response===1){
    const error=await shell.openPath(file);
    if(error)dialog.showErrorBox('Could not open export',error);
  }
}

function deliveredArchive(){
  archive ??= createDeliveredArchive(data);
  return archive;
}

async function exportSheet(rows,filename){const workbook=makeWorkbook(rows);const name=path.basename(String(filename||'DOMEX_Meter.xlsx')).replace(/[<>:"/\\|?*]/g,'_').replace(/\.xlsx$/i,'')+'.xlsx';const selected=await dialog.showSaveDialog(window,{defaultPath:name,filters:[{name:'Excel workbook',extensions:['xlsx']}]});if(selected.canceled)return {message:'Export cancelled.'};await workbook.xlsx.writeFile(selected.filePath);void offerExportOpen(selected.filePath).catch(()=>{});return {message:'Excel workbook saved: '+path.basename(selected.filePath)};}
async function setup(){
  app.setAppUserModelId('com.domex.dailyreports');vault=new Vault(data,safeStorage);await migrateLegacy();
  try{state=vault.read();}catch(error){
    if(testMode||smoke)throw error;
    const answer=await dialog.showMessageBox({type:'error',buttons:['Cancel','Choose encrypted backup'],defaultId:0,cancelId:0,message:error.message});if(answer.response!==1)throw error;
    const chosen=await dialog.showOpenDialog({defaultPath:path.join(data,'backups'),properties:['openFile'],filters:[{name:'Encrypted DOMEX backup',extensions:['dpapi']}]});if(chosen.canceled)throw error;
    const recovered=JSON.parse(safeStorage.decryptString(fs.readFileSync(chosen.filePaths[0])));if(!recovered.values||Array.isArray(recovered.values))throw Error('The selected backup is invalid.');
    fs.copyFileSync(vault.file,path.join(data,'workspace-preserved-'+Date.now()+'.dpapi'));vault.write({...recovered,restorePending:true});state=vault.read();
  }
  state.values??={};state.settings??={};
  if(testMode&&process.env.DOMEX_DESKTOP_TEST_SEED&&!fs.existsSync(vault.file))save(s=>({...s,values:JSON.parse(fs.readFileSync(process.env.DOMEX_DESKTOP_TEST_SEED,'utf8'))}));
  vault.backup();
  protocol.handle('domex',request=>createResponse(request,{root,net}));
  if(testMode&&process.env.DOMEX_DESKTOP_TEST_OFFLINE==='1')session.defaultSession.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*','wss://*/*']},(_details,callback)=>callback({cancel:true}));
  updater=createUpdater({directory:data,publicKey:fs.readFileSync(path.join(__dirname,'release-public-key.pem'),'utf8'),version:VERSION,fetch:net.fetch});
  const auth=createAuthentication({fetch:net.fetch,read:()=>state,write:save});
  const bounds=state.settings.bounds||{},valid=Number.isFinite(bounds.x)&&Number.isFinite(bounds.y)&&screen.getAllDisplays().some(d=>bounds.x<d.workArea.x+d.workArea.width&&bounds.x+(bounds.width||1200)>d.workArea.x&&bounds.y<d.workArea.y+d.workArea.height&&bounds.y+(bounds.height||800)>d.workArea.y);
  if(!testMode&&!smoke&&!interaction){splash=new BrowserWindow({width:440,height:300,frame:false,resizable:false,alwaysOnTop:false,show:true,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}});await splash.loadFile(path.join(__dirname,'splash.html'));}
  window=new BrowserWindow({title:'DOMEX Daily Report System',width:Math.max(1000,Math.min(bounds.width||1440,2400)),height:Math.max(650,Math.min(bounds.height||960,1600)),...(valid?{x:bounds.x,y:bounds.y}:{}),minWidth:1000,minHeight:650,show:false,frame:false,icon,backgroundColor:'#fbf5ec',webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true,spellcheck:false,additionalArguments:['--domex-version='+VERSION]}});
  starting=false;
  Menu.setApplicationMenu(Menu.buildFromTemplate([{label:'Workspace',submenu:[{label:'Reload',role:'reload',accelerator:'Ctrl+R'},{label:'Print',accelerator:'Ctrl+P',click:()=>window?.webContents.print({printBackground:true})},{label:'Zoom in',role:'zoomIn'},{label:'Zoom out',role:'zoomOut'},{type:'separator'},{label:'Quit',click:()=>{quitting=true;app.quit();}}]}]));
  window.webContents.on('will-navigate',(event,url)=>{if(!trustedUrl(url)){event.preventDefault();if(url.startsWith('https://'))shell.openExternal(url).catch(()=>{});}});
  window.webContents.setWindowOpenHandler(({url})=>{
    if(url.startsWith('https://'))shell.openExternal(url).catch(()=>{});return {action:'deny'};
  });
  window.webContents.on('will-attach-webview',event=>event.preventDefault());
  session.defaultSession.setPermissionRequestHandler((contents,permission,callback)=>callback(contents===window?.webContents&&trustedUrl(contents.getURL())&&permission==='clipboard-sanitized-write'));
  session.defaultSession.on('will-download',(_event,item,contents)=>{
    if(contents!==window?.webContents)return;
    const name=path.basename(item.getFilename());
    item.setSaveDialogOptions({defaultPath:path.join(app.getPath('documents'),name)});
    item.once('done',(_e,result)=>{if(result==='completed')void offerExportOpen(item.getSavePath()).catch(()=>{});});
  });
  window.on('maximize',tellState);window.on('unmaximize',tellState);
  window.on('close',event=>{if(state.settings.closeToTray&&!quitting&&!testMode&&!smoke&&!interaction){event.preventDefault();window.hide();return;}save(s=>({...s,settings:{...s.settings,bounds:window.getNormalBounds(),maximized:window.isMaximized()}}));});
  window.on('closed',()=>{window=null;});
  ipcMain.on('desktop:storage-read',event=>{try{trusted(event);const values={...state.values};if(!testMode){const key='daily-courier-report-system-session-v1';try{const saved=JSON.parse(values[key]||'null');if(saved){const lease=saved.authProvider==='google'&&state.googleLease?.email===saved.email?state.googleLease:state.accounts?.[String(saved.homeBranchName||saved.branchName).toLowerCase()];if(!lease||!Number.isFinite(lease.verifiedAt)||Date.now()-lease.verifiedAt>7*86400000)delete values[key];}}catch{delete values[key];}}event.returnValue={values,restorePending:Boolean(state.restorePending)};}catch(error){event.returnValue={error:error.message};}});
  ipcMain.on('desktop:storage-write',(event,op)=>{try{trusted(event);if(!op||!['set','remove','clear'].includes(op.type)||typeof(op.key||'')!=='string'||String(op.key||'').length>500||op.type==='set'&&(typeof op.value!=='string'||op.value.length>50*1024*1024))throw Error('Invalid cache operation.');save(s=>{const values={...s.values};if(op.type==='set')Object.defineProperty(values,op.key,{value:op.value,enumerable:true,writable:true,configurable:true});if(op.type==='remove')delete values[op.key];return {...s,values:op.type==='clear'?{}:values};});event.returnValue={ok:true};}catch(error){event.returnValue={error:error.message};}});
  handle('desktop:archive-delivered',(meta,pdf)=>deliveredArchive().save(meta,pdf));
  handle('desktop:open-archived-delivered',async meta=>{
    const file=deliveredArchive().find(meta);
    if(!file)throw Error('No local Delivered PDF for this rider and date.');
    const error=await shell.openPath(file);if(error)throw Error(error);
    return {ok:true};
  });
  handle('desktop:open-database',async()=>{
    const error=await shell.openPath(deliveredArchive().directory);if(error)throw Error(error);
    return {ok:true};
  });
  handle('desktop:version',()=>VERSION);handle('domex:export-sheet',exportSheet);
  let rendererReady=false;
  const showReady=()=>{if(rendererReady||!window)return;rendererReady=true;splash?.destroy();splash=null;if(!smoke){window.show();if(state.settings.maximized)window.maximize();}};
  handle('desktop:ready',()=>{showReady();return {ok:true};});
  handle('desktop:startup-error',message=>{log('Renderer startup failed');splash?.destroy();dialog.showErrorBox('DOMEX could not open the workspace',typeof message==='string'?message.slice(0,1000):'Renderer startup failed.');quitting=true;app.quit();return {ok:false};});
  handle('desktop:window',action=>{if(!['minimize','maximize','restore','close'].includes(action))throw Error('Invalid window action.');if(action==='maximize'){window.isMaximized()?window.unmaximize():window.maximize();}else window[action]();return {maximized:window?.isMaximized()||false};});
  handle('desktop:info',()=>({version:VERSION,settings:state.settings,restorePending:Boolean(state.restorePending),canDiscardRestore:Boolean(state.beforeRestoreFile&&fs.existsSync(state.beforeRestoreFile)),encryption:safeStorage.isEncryptionAvailable(),backupCount:fs.existsSync(path.join(data,'backups'))?fs.readdirSync(path.join(data,'backups')).length:0}));
  handle('desktop:settings',patch=>{if(!patch||Object.keys(patch).some(k=>!['closeToTray','startup','automaticUpdates'].includes(k))||Object.values(patch).some(v=>typeof v!=='boolean'))throw Error('Invalid desktop settings.');if('startup'in patch)app.setLoginItemSettings({openAtLogin:patch.startup,path:app.getPath('exe')});save(s=>({...s,settings:{...s.settings,...patch}}));return state.settings;});
  handle('desktop:notify',input=>{if(typeof input?.title!=='string'||typeof input?.body!=='string')throw Error('Invalid notification.');notify(input.title,input.body);return {ok:true};});
  handle('desktop:print',()=>new Promise((resolve,reject)=>window.webContents.print({printBackground:true},(ok,reason)=>ok?resolve({ok:true}):reject(Error(reason||'Printing cancelled.')))));
  handle('desktop:print-html',async html=>{if(typeof html!=='string'||html.length>2000000)throw Error('Invalid print document.');const printWindow=new BrowserWindow({show:false,parent:window,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}});try{const prefix='<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data: domex:; font-src data: domex:; base-uri domex:"><base href="domex://app/">';await printWindow.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent(prefix+html));await Promise.race([printWindow.webContents.executeJavaScript('document.fonts.ready.then(()=>Promise.all([...document.images].map(i=>i.complete?null:new Promise(r=>{i.onload=r;i.onerror=r}))))'),new Promise(r=>setTimeout(r,5000))]);return await new Promise((resolve,reject)=>printWindow.webContents.print({printBackground:true},(ok,reason)=>ok?resolve({ok:true}):reject(Error(reason||'Printing cancelled.'))));}finally{printWindow.destroy();}});
  handle('desktop:backup',async()=>{const target=await dialog.showSaveDialog(window,{defaultPath:'DOMEX-Encrypted-Backup-'+new Date().toISOString().slice(0,10)+'.dpapi',filters:[{name:'Encrypted DOMEX backup',extensions:['dpapi']}]});if(target.canceled)return {cancelled:true};save(s=>s);fs.copyFileSync(vault.file,target.filePath);return {ok:true};});
  handle('desktop:restore',async()=>{const selected=await dialog.showOpenDialog(window,{properties:['openFile'],filters:[{name:'Encrypted DOMEX backup',extensions:['dpapi']}]});if(selected.canceled)return {cancelled:true};if(fs.statSync(selected.filePaths[0]).size>85*1024*1024)throw Error('Backup exceeds the cache safety limit.');const incoming=JSON.parse(safeStorage.decryptString(fs.readFileSync(selected.filePaths[0])));if(!incoming.values||typeof incoming.values!=='object'||Array.isArray(incoming.values))throw Error('Invalid backup.');const answer=await dialog.showMessageBox(window,{type:'warning',buttons:['Cancel','Restore local cache'],defaultId:0,cancelId:0,message:'Restore this local cache? A safety copy is saved first. Server synchronization is paused until you explicitly resume it in Desktop settings.'});if(answer.response!==1)return {cancelled:true};const safety=path.join(data,'before-restore-'+Date.now()+'.dpapi');if(fs.existsSync(vault.file))fs.copyFileSync(vault.file,safety);save(s=>({...s,values:incoming.values,restorePending:true,beforeRestoreFile:safety,restoredAt:Date.now()}));window.reload();return {ok:true};});
  handle('desktop:restore-decision',choice=>{if(!state.restorePending)throw Error('No restored backup is waiting for review.');if(!['resume','discard'].includes(choice))throw Error('Invalid restore decision.');if(choice==='discard'){const prior=JSON.parse(safeStorage.decryptString(fs.readFileSync(state.beforeRestoreFile)));save(s=>({...s,values:prior.values,restorePending:false}));}else save(s=>({...s,restorePending:false}));window.reload();return {ok:true};});
  handle('desktop:login',auth);
  handle('desktop:update',async action=>{if(action==='check')return updater.check();if(action==='download')return updater.download();if(action==='install'){const file=await updater.ready();const answer=await dialog.showMessageBox(window,{type:'question',buttons:['Cancel','Install verified update'],defaultId:0,cancelId:0,message:'Install the verified DOMEX update? Save unfinished forms first. DOMEX will close.'});if(answer.response!==1)return {cancelled:true};save(s=>s);fs.copyFileSync(vault.file,path.join(data,'before-update-'+Date.now()+'.dpapi'));spawn(file,[],{detached:true,stdio:'ignore',windowsHide:true}).unref();quitting=true;app.quit();return {ok:true};}throw Error('Invalid update action.');});
  let googlePending=false;
  handle('desktop:google-login',async()=>{
    if(googlePending)throw Error('Google sign-in is already open in your browser.');googlePending=true;
    async function post(route,body){const response=await net.fetch(BACKEND+'/api/desktop-session/google/'+route,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(15000),redirect:'error'});const value=await response.json();if(!response.ok)throw Error(value.error||'Google sign-in service failed.');return value;}
    try{const verifier=crypto.randomBytes(32).toString('base64url'),challenge=crypto.createHash('sha256').update(verifier).digest('base64url'),start=await post('start',{challenge});if(!/^[a-f0-9]{64}$/.test(start.id)||start.url!==BACKEND+'/desktop-auth/?request='+start.id)throw Error('Invalid browser sign-in destination.');await shell.openExternal(start.url);const deadline=Date.now()+175000;while(Date.now()<deadline){await new Promise(r=>setTimeout(r,2000));const result=await post('poll',{id:start.id,verifier});if(result.credential){const profile=JSON.parse(Buffer.from(result.credential.idToken.split('.')[1],'base64url'));save(s=>({...s,googleLease:{email:profile.email,verifiedAt:Date.now()}}));show();return result.credential;}}throw Error('Google sign-in timed out. Please try again.');}finally{googlePending=false;}
  });
  if(!testMode&&!smoke&&!interaction){tray=new Tray(icon);tray.setToolTip('DOMEX Daily Report System');tray.setContextMenu(Menu.buildFromTemplate([{label:'Open DOMEX',click:show},{label:'Back up now',click:()=>{vault.backup();notify('DOMEX backup','Encrypted local backup is up to date.');}},{type:'separator'},{label:'Quit',click:()=>{quitting=true;app.quit();}}]));tray.on('double-click',show);}
  setTimeout(()=>{if(!rendererReady&&window){splash?.destroy();dialog.showErrorBox('DOMEX startup did not finish','The bundled interface did not open. Your cached data is preserved. Reinstall the application or restore a valid local backup.');quitting=true;app.quit();}},20000).unref();
  await window.loadURL(ORIGIN+(interaction?'/desktop-interaction/':'/dashboard/'));
  if(smoke){await new Promise(r=>setTimeout(r,10000));window.maximize();await new Promise(r=>setTimeout(r,250));const maximized=window.isMaximized();window.minimize();await new Promise(r=>setTimeout(r,250));const minimized=window.isMinimized();window.restore();const result=await window.webContents.executeJavaScript('({title:document.title,text:document.body.innerText.length,desktop:!!window.domexDesktop,local:location.href})');if(!maximized||!minimized||!result.desktop||!result.local.startsWith(ORIGIN))throw Error('Standalone desktop smoke test failed.');fs.writeFileSync(path.join(data,'smoke-result.json'),JSON.stringify({...result,maximized,minimized}));quitting=true;window.close();}
  if(!testMode&&!smoke&&!interaction){const checkUpdates=()=>{if(state.settings.automaticUpdates===false)return;updater.check().then(update=>{if(update.available&&state.settings.lastNotifiedVersion!==update.version){notify('DOMEX update available','Open Desktop settings to download version '+update.version);save(s=>({...s,settings:{...s.settings,lastNotifiedVersion:update.version}}));}}).catch(()=>{});};setTimeout(checkUpdates,30000).unref();setInterval(checkUpdates,6*60*60*1000).unref();}
}
if(!app.requestSingleInstanceLock())app.quit();else{
  app.on('second-instance',show);app.on('activate',show);app.on('before-quit',()=>{quitting=true;archive?.close();archive=null;});app.on('window-all-closed',()=>{if(starting)return;if(!state?.settings.closeToTray||quitting||testMode||smoke||interaction)app.quit();});
  app.whenReady().then(setup).catch(error=>{log(error.message);splash?.destroy();if(testMode||smoke){fs.writeFileSync(path.join(data,'startup-error.txt'),error.stack||error.message);app.exit(1);}else{dialog.showErrorBox('DOMEX could not start',error.message);app.quit();}});
}
