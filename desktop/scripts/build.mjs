import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..'),desktop=path.join(root,'desktop/electron');
function run(file,args,cwd=root,env={}){const result=spawnSync(file,args,{cwd,env:{...process.env,...env},stdio:'inherit'});if(result.error)throw result.error;if(result.status!==0)process.exit(result.status||1);}
if(!fs.existsSync(path.join(desktop,'node_modules/electron-builder')))throw Error('Run npm ci --prefix desktop/electron first.');
if(!fs.existsSync(path.join(desktop,'release-public-key.pem')))throw Error('The pinned release verification public key is missing.');
run(process.execPath,['node_modules/vite/bin/vite.js','build','--mode','desktop','--outDir','desktop/electron/frontend','--emptyOutDir'],root,{VITE_DESKTOP:'true',VITE_WHATSAPP_API_BASE_URL:''});
fs.copyFileSync(path.join(root,'desktop/assets/domex.ico'),path.join(desktop,'frontend/desktop-icon.ico'));
if(process.argv.includes('--renderer')){
  console.log('Bundled desktop renderer rebuilt.');
}else if(process.argv.includes('--dev')){
  const local=path.join(root,'desktop/runtime/electron/electron.exe');
  const executable=fs.existsSync(local)?local:(await import(path.join(desktop,'node_modules/electron/index.js'))).default;
  run(executable,[desktop],root); // Bundled production assets; no Vite dev server.
}else{
  const args=['node_modules/electron-builder/cli.js','--config','builder.json','--win','nsis','--x64','--publish','never'];
  const runtime=path.join(root,'desktop/runtime/electron');if(fs.existsSync(path.join(runtime,'electron.exe')))args.push('--config.electronDist='+runtime);
  run(process.execPath,args,desktop);
}
