const crypto=require('node:crypto');
const {promisify}=require('node:util');
const pbkdf2=promisify(crypto.pbkdf2);
function createAuthentication({fetch,read,write}){
  return async input=>{
    const branch=String(input?.branchName||'').trim().toLowerCase(),password=input?.password;
    if(!branch||branch.length>100||typeof password!=='string'||!password||password.length>256)throw Error('Enter a valid branch name and password.');
    let response;
    try{response=await fetch('https://bot.domex.work.gd/api/desktop-session/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({branchName:branch,password}),signal:AbortSignal.timeout(12000),redirect:'error'});}
    catch(error){
      const accounts=read().accounts||{},saved=Object.hasOwn(accounts,branch)?accounts[branch]:null;if(!saved||!Number.isFinite(saved.verifiedAt)||Date.now()-saved.verifiedAt>7*86400000)throw Error('First sign-in, or sign-in after seven days offline, requires a server connection.');
      const supplied=await pbkdf2(password,saved.salt,210000,32,'sha256');
      if(!crypto.timingSafeEqual(supplied,Buffer.from(saved.verifier,'hex')))throw Error('Invalid branch name or password.');
      return {...saved.user,offline:true};
    }
    const result=await response.json();if(!response.ok)throw Error(result.error||'Sign-in failed.');
    const salt=crypto.randomBytes(24).toString('hex'),verifier=(await pbkdf2(password,salt,210000,32,'sha256')).toString('hex');
    write(state=>({...state,accounts:{...state.accounts,[branch]:{user:result.user,salt,verifier,verifiedAt:Date.now()}}}));
    return result.user;
  };
}
module.exports={createAuthentication};
