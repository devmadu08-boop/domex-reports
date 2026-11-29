import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
const PROJECT='domexrep-e30c4';
const API_KEY=process.env.VITE_FIREBASE_API_KEY||'AIzaSyCkhI0fNJed9M-r803cvLyp9w05FtzeqMY';
const DATABASE=process.env.VITE_FIREBASE_DATABASE_URL||'https://domexrep-e30c4-default-rtdb.firebaseio.com';
const error=(message,status=400)=>Object.assign(Error(message),{status});
const equal=(a,b)=>crypto.timingSafeEqual(crypto.createHash('sha256').update(String(a)).digest(),crypto.createHash('sha256').update(String(b)).digest());
let firebaseToken=null,certificates=null;
async function requestJson(url,options={}){const response=await fetch(url,{...options,signal:AbortSignal.timeout(12000)});if(!response.ok)throw error('The shared account service is unavailable.',503);return response.json();}
async function readUsers(){
  if(!firebaseToken||firebaseToken.expires<Date.now()){
    const auth=await requestJson('https://identitytoolkit.googleapis.com/v1/accounts:signUp?key='+API_KEY,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({returnSecureToken:true})});
    firebaseToken={value:auth.idToken,expires:Date.now()+45*60000};
  }
  const result=await requestJson(DATABASE+'/reportSystemAdmin/users.json?auth='+encodeURIComponent(firebaseToken.value));
  return Array.isArray(result?.users)?result.users:[];
}
export async function verifyGoogleFirebaseToken(token){
  if(typeof token!=='string'||token.length>12000)throw error('Invalid Google sign-in.',401);
  let header,payload,parts;try{parts=token.split('.');header=JSON.parse(Buffer.from(parts[0],'base64url'));payload=JSON.parse(Buffer.from(parts[1],'base64url'));}catch{throw error('Invalid Google sign-in.',401);}
  if(parts.length!==3||header.alg!=='RS256'||typeof header.kid!=='string')throw error('Invalid Google sign-in.',401);
  if(!certificates||certificates.expires<Date.now()||!certificates.keys[header.kid])certificates={keys:await requestJson('https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'),expires:Date.now()+3600000};
  const cert=certificates.keys[header.kid];if(!cert)throw error('Google sign-in could not be verified.',401);
  const verified=crypto.verify('RSA-SHA256',Buffer.from(parts[0]+'.'+parts[1]),new crypto.X509Certificate(cert).publicKey,Buffer.from(parts[2],'base64url'));
  const now=Date.now()/1000;
  if(!verified||payload.aud!==PROJECT||payload.iss!=='https://securetoken.google.com/'+PROJECT||typeof payload.sub!=='string'||!payload.sub||!Number.isFinite(payload.exp)||!Number.isFinite(payload.iat)||payload.exp<now||payload.iat>now+60||payload.firebase?.sign_in_provider!=='google.com')throw error('Google sign-in could not be verified.',401);
  return payload;
}
export function createDesktopSessionRoutes({users=readUsers,verifyGoogle=verifyGoogleFirebaseToken,adminPassword=()=>{try{return process.env.DOMEX_DESKTOP_ADMIN_PASSWORD||JSON.parse(fs.readFileSync(process.env.DOMEX_DESKTOP_AUTH_CONFIG||'/etc/domex/desktop-auth.json','utf8')).adminPassword;}catch{return null;}}}={}){
  const router=express.Router(),attempts=new Map(),handoffs=new Map();
  const route=fn=>async(req,res)=>{try{res.set('Cache-Control','no-store');res.json(await fn(req));}catch(e){res.status(e.status||503).json({error:e.status?e.message:'The desktop account service is unavailable.'});}};
  router.use((req,res,next)=>{for(const [k,v]of attempts)if(v.until<Date.now())attempts.delete(k);for(const[k,v]of handoffs)if(v.expires<Date.now())handoffs.delete(k);if(attempts.size>5000){res.status(429).json({error:'Please try again shortly.'});return;}const key=req.ip+':'+req.path,a=attempts.get(key)||{count:0,until:Date.now()+60000};if(++a.count>(req.path==='/google/poll'?300:90)){res.status(429).json({error:'Too many requests. Try again in a minute.'});return;}attempts.set(key,a);next();});
  router.post('/login',route(async req=>{
    const branch=String(req.body?.branchName||'').trim().toLowerCase(),password=req.body?.password;
    if(!branch||branch.length>100||typeof password!=='string'||!password||password.length>256)throw error('Invalid branch name or password.',401);
    const key=req.ip+':login:'+branch,attempt=attempts.get(key)||{count:0,until:Date.now()+600000};if(++attempt.count>8)throw error('Too many sign-in attempts. Try again in ten minutes.',429);attempts.set(key,attempt);
    let user;
    if(branch==='madu'){
      const expected=adminPassword();if(!expected)throw error('Desktop administrator sign-in is not configured on the server.',503);
      if(equal(password,expected))user={id:'system-admin',branchName:'madu',role:'superadmin',authProvider:'password',status:'approved'};
    }else user=(await users()).find(u=>String(u.branchName||'').trim().toLowerCase()===branch&&u.authProvider!=='google'&&u.status!=='disabled'&&u.status!=='pending'&&equal(password,u.password||''));
    if(!user)throw error('Invalid branch name or password.',401);
    attempts.delete(key);const {password:removed,...safe}=user;return {user:safe};
  }));
  router.post('/google/start',route(async req=>{
    if(typeof req.body?.challenge!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(req.body.challenge))throw error('Invalid sign-in challenge.');
    if(handoffs.size>=500)throw error('Sign-in service is busy.',429);
    const id=crypto.randomBytes(32).toString('hex');handoffs.set(id,{challenge:req.body.challenge,expires:Date.now()+180000,result:null});return {id,url:'https://bot.domex.work.gd/desktop-auth/?request='+id};
  }));
  router.post('/google/complete',route(async req=>{
    const entry=handoffs.get(req.body?.id);if(!entry||entry.expires<Date.now()||entry.result)throw error('This sign-in request has expired or was already used.',410);
    const identity=await verifyGoogle(req.body.firebaseIdToken),credential=req.body.credential;
    if(typeof credential?.idToken!=='string'||credential.idToken.length>12000||typeof credential.accessToken!=='string'||credential.accessToken.length>12000)throw error('Invalid Google credential.');
    let google;try{google=JSON.parse(Buffer.from(credential.idToken.split('.')[1],'base64url'));}catch{throw error('Invalid Google credential.');}
    if(!identity.firebase?.identities?.['google.com']?.includes(google.sub))throw error('Google account identity did not match.',401);
    if(handoffs.get(req.body.id)!==entry||entry.expires<Date.now()||entry.result)throw error('This sign-in request has expired or was already used.',410);
    entry.result={idToken:credential.idToken,accessToken:credential.accessToken};return {ok:true};
  }));
  router.post('/google/poll',route(async req=>{
    const entry=handoffs.get(req.body?.id),verifier=req.body?.verifier;if(!entry||entry.expires<Date.now())throw error('Sign-in expired. Please try again.',410);
    if(typeof verifier!=='string'||verifier.length>150||!equal(crypto.createHash('sha256').update(verifier).digest('base64url'),entry.challenge))throw error('Invalid sign-in verifier.',401);
    if(!entry.result)return {pending:true};const credential=entry.result;handoffs.delete(req.body.id);return {credential};
  }));
  return router;
}
