const {contextBridge,ipcRenderer}=require('electron');
const invoke=(channel,...args)=>ipcRenderer.invoke(channel,...args);
contextBridge.exposeInMainWorld('domexDesktop',{
  version:process.argv.find(arg=>arg.startsWith('--domex-version='))?.split('=')[1]||'1.0.0',storageRead:()=>ipcRenderer.sendSync('desktop:storage-read'),storageWrite:operation=>ipcRenderer.sendSync('desktop:storage-write',operation),
  window:action=>invoke('desktop:window',action),info:()=>invoke('desktop:info'),settings:patch=>invoke('desktop:settings',patch),
  ready:()=>invoke('desktop:ready'),startupError:message=>invoke('desktop:startup-error',String(message).slice(0,1000)),
  notify:(title,body)=>invoke('desktop:notify',{title,body}),print:()=>invoke('desktop:print'),printHtml:html=>invoke('desktop:print-html',html),backup:()=>invoke('desktop:backup'),restore:()=>invoke('desktop:restore'),restoreDecision:choice=>invoke('desktop:restore-decision',choice),
  saveDeliveredPdf:(meta,pdf)=>invoke('desktop:archive-delivered',meta,pdf),
  openDeliveredPdf:meta=>invoke('desktop:open-archived-delivered',meta),
  openDatabase:()=>invoke('desktop:open-database'),
  update:action=>invoke('desktop:update',action),login:input=>invoke('desktop:login',input),googleLogin:()=>invoke('desktop:google-login'),
  onWindowState:callback=>{const handler=(_event,state)=>callback(state);ipcRenderer.on('desktop:window-state',handler);return ()=>ipcRenderer.removeListener('desktop:window-state',handler);},
});
contextBridge.exposeInMainWorld('pywebview',{api:{export_sheet:(rows,name)=>invoke('domex:export-sheet',rows,name),get_version:()=>invoke('desktop:version')}});
window.addEventListener('DOMContentLoaded',()=>window.dispatchEvent(new Event('pywebviewready')));
