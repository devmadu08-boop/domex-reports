const path=require('node:path');
const fs=require('node:fs/promises');
const {pathToFileURL}=require('node:url');
const ORIGIN='domex://app', BACKEND='https://bot.domex.work.gd';
const CSP="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; img-src 'self' data: blob: https://*.googleusercontent.com; font-src 'self' data: https://fonts.gstatic.com; connect-src 'self' https://*.googleapis.com https://*.firebaseio.com wss://*.firebaseio.com https://*.firebasedatabase.app wss://*.firebasedatabase.app https://*.firebaseapp.com https://openrouter.ai https://*.google-analytics.com; frame-src https://*.firebaseapp.com blob:; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'self'";
function trustedUrl(value){try{const u=new URL(value);return u.protocol==='domex:'&&u.hostname==='app'&&!u.port&&!u.username&&!u.password;}catch{return false;}}
function assetPath(root,pathname){
  let decoded;try{decoded=decodeURIComponent(pathname);}catch{return null;}
  if(decoded.includes('\\')||decoded.includes('\0')||decoded.split('/').includes('..'))return null;
  const target=path.resolve(root,'.'+decoded);
  return target===root||target.startsWith(root+path.sep)?target:null;
}
async function createResponse(request,{root,net}) {
  if(!trustedUrl(request.url))return new Response('Not found',{status:404});
  const url=new URL(request.url);
  if(url.pathname.startsWith('/api/')){
    try{
      const headers=new Headers(request.headers);for(const k of ['origin','referer','host','cookie'])headers.delete(k);
      return await net.fetch(BACKEND+url.pathname+url.search,{method:request.method,headers,body:['GET','HEAD'].includes(request.method)?undefined:await request.arrayBuffer(),redirect:'error',signal:AbortSignal.timeout(30000)});
    }catch{return Response.json({error:'The DOMEX server is unavailable. Local reports remain saved; reconnect to use WhatsApp and server features.'},{status:503});}
  }
  if(!['GET','HEAD'].includes(request.method))return new Response('Method not allowed',{status:405});
  let file=assetPath(root,url.pathname);if(!file)return new Response('Not found',{status:404});
  try{if(!(await fs.stat(file)).isFile())file=path.join(root,'index.html');}catch{if(path.extname(url.pathname))return new Response('Not found',{status:404});file=path.join(root,'index.html');}
  const response=await net.fetch(pathToFileURL(file).href);
  const headers=new Headers(response.headers);headers.set('Content-Security-Policy',CSP);headers.set('X-Content-Type-Options','nosniff');headers.set('Cache-Control','no-store');
  return new Response(request.method==='HEAD'?null:response.body,{status:response.status,headers});
}
module.exports={ORIGIN,BACKEND,CSP,trustedUrl,assetPath,createResponse};
