export function installDesktopStorage(bridge) {
  const initial=bridge.storageRead();
  if(initial.error)throw Error(initial.error);
  let data=Object.assign(Object.create(null),initial.values||{});
  const sessionPrefix='domex-native-session::';
  function create(prefix){const keys=()=>Object.keys(data).filter(k=>prefix?k.startsWith(prefix):!k.startsWith(sessionPrefix));return {get length(){return keys().length;},key:index=>keys()[index]?.slice(prefix.length)??null,getItem:key=>data[prefix+String(key)]??null,
    setItem(key,value){key=prefix+String(key);value=String(value);const result=bridge.storageWrite({type:'set',key,value});if(result.error)throw Error(result.error);data[key]=value;},
    removeItem(key){key=prefix+String(key);const result=bridge.storageWrite({type:'remove',key});if(result.error)throw Error(result.error);delete data[key];},
    clear(){for(const key of keys()){const result=bridge.storageWrite({type:'remove',key});if(result.error)throw Error(result.error);delete data[key];}}};}
  Object.defineProperty(window,'localStorage',{value:create(''),configurable:false});
  Object.defineProperty(window,'sessionStorage',{value:create(sessionPrefix),configurable:false});
  window.domexDesktopRestorePending=Boolean(initial.restorePending);
}
