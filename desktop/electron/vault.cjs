const fs=require('node:fs');
const path=require('node:path');
class Vault {
  constructor(directory,crypto){this.directory=directory;this.crypto=crypto;this.file=path.join(directory,'workspace.dpapi');fs.mkdirSync(directory,{recursive:true});}
  read(){
    if(!fs.existsSync(this.file))return {};
    let value;
    try{value=JSON.parse(this.crypto.decryptString(fs.readFileSync(this.file)));}
    catch(error){throw new Error('The encrypted desktop cache cannot be opened. Original data was preserved. Restore a backup using the same Windows account.');}
    if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Invalid desktop cache. The original file was preserved.');
    if((value.schemaVersion||1)>1)throw Error('This cache needs a newer DOMEX application. It was preserved.');
    return value;
  }
  write(value){
    if(!this.crypto.isEncryptionAvailable())throw Error('Windows secure storage is unavailable. Data was not written as plaintext.');
    const text=JSON.stringify({...value,schemaVersion:1});if(Buffer.byteLength(text)>80*1024*1024)throw Error('Desktop cache exceeds the safety limit. Export a backup before continuing.');
    this.backup();const temp=this.file+'.tmp';const fd=fs.openSync(temp,'w',0o600);
    try{fs.writeFileSync(fd,this.crypto.encryptString(text));fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
    fs.renameSync(temp,this.file);
  }
  backup(){
    if(!fs.existsSync(this.file))return;
    const directory=path.join(this.directory,'backups');fs.mkdirSync(directory,{recursive:true});
    const date=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Colombo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()).replaceAll('/','-');
    const file=path.join(directory,'workspace-'+date+'.dpapi');
    if(!fs.existsSync(file))fs.copyFileSync(this.file,file,fs.constants.COPYFILE_EXCL);
  }
}
module.exports={Vault};
