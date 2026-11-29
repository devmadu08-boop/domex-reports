const crypto=require('node:crypto');
const fs=require('node:fs');
const path=require('node:path');
const {pipeline}=require('node:stream/promises');
const {Readable,Transform}=require('node:stream');
const UPDATE_URL='https://bot.domex.work.gd/downloads/desktop/releases/stable.json';
function validateManifest(envelope,publicKey,currentVersion){
  if(!envelope?.payload||typeof envelope.signature!=='string')throw Error('Unsigned update metadata was rejected.');
  if(!crypto.verify(null,Buffer.from(JSON.stringify(envelope.payload)),publicKey,Buffer.from(envelope.signature,'base64')))throw Error('Update signature verification failed.');
  const p=envelope.payload,u=new URL(p.url);
  if(!/^\d+\.\d+\.\d+$/.test(p.version)||!u.href.startsWith('https://bot.domex.work.gd/downloads/desktop/releases/')||u.username||u.password||u.port||!u.pathname.endsWith('.exe')||!/^[a-f0-9]{128}$/.test(p.sha512)||!Number.isSafeInteger(p.size)||p.size<1||p.size>600*1024*1024)throw Error('Invalid signed release metadata.');
  const a=p.version.split('.').map(Number),b=currentVersion.split('.').map(Number);
  return a.some((n,i)=>n>b[i]&&a.slice(0,i).every((v,j)=>v===b[j]))?p:null;
}
async function verifyArtifact(file,release){
  const hash=crypto.createHash('sha512');let size=0;for await(const chunk of fs.createReadStream(file)){hash.update(chunk);size+=chunk.length;}
  if(size!==release.size||hash.digest('hex')!==release.sha512)throw Error('The update installer failed integrity verification.');
}
function createUpdater({directory,publicKey,version,fetch}){
  let release=null,downloaded=null;
  return {
    async check(){const response=await fetch(UPDATE_URL,{redirect:'error',signal:AbortSignal.timeout(15000)});if(response.status===404)return {available:false};if(!response.ok)throw Error('Update service is unavailable.');const text=await response.text();if(text.length>16384)throw Error('Invalid update metadata.');release=validateManifest(JSON.parse(text),publicKey,version);return {available:Boolean(release),version:release?.version};},
    async download(){
      if(!release)throw Error('Check for an available update first.');const selected=release,folder=path.join(directory,'updates',selected.version);fs.mkdirSync(folder,{recursive:true});
      const file=path.join(folder,'DOMEX-Daily-Report-Setup.exe'),partial=file+'.partial';
      const response=await fetch(selected.url,{redirect:'error',signal:AbortSignal.timeout(20*60*1000)});if(!response.ok)throw Error('Update download failed.');
      let received=0;const limit=new Transform({transform(chunk,_encoding,callback){received+=chunk.length;callback(received>selected.size?Error('Update download exceeded its signed size.'):null,chunk);}});
      await pipeline(Readable.fromWeb(response.body),limit,fs.createWriteStream(partial,{mode:0o600}));await verifyArtifact(partial,selected);fs.renameSync(partial,file);downloaded={file,release:selected};return {ready:true,version:selected.version};
    },
    async ready(){if(!downloaded)throw Error('Download and verify an update before installing.');await verifyArtifact(downloaded.file,downloaded.release);return downloaded.file;},
  };
}
module.exports={createUpdater,validateManifest,verifyArtifact};
