// Three-way merge of persisted business data. Metadata is deliberately excluded.
function firebaseShape(value){if(value==null)return undefined;if(Array.isArray(value))return value.length?value.map(v=>firebaseShape(v)??null):undefined;if(typeof value==='object'){const entries=Object.entries(value).map(([k,v])=>[k,firebaseShape(v)]).filter(([,v])=>v!==undefined);return entries.length?Object.fromEntries(entries):undefined;}return value;}
export const stableDesktopJson = value => JSON.stringify(firebaseShape(value),(_key,item)=>item&&typeof item==='object'&&!Array.isArray(item)?Object.fromEntries(Object.entries(item).sort(([a],[b])=>a.localeCompare(b))):item);
const equal = (a,b) => stableDesktopJson(a) === stableDesktopJson(b);
const object = v => v && typeof v === 'object' && !Array.isArray(v);
export function mergeDesktopSnapshots(base, local, remote, resolution = null) {
  const conflicts=[];
  function merge(b,l,r,p) {
    if(equal(l,b))return structuredClone(r);
    if(equal(r,b)||equal(l,r))return structuredClone(l);
    if(['/updatedAt','/cloudLastSyncedAt','/lastAutoBackupAt'].some(key=>p.endsWith(key))&&typeof l==='string'&&typeof r==='string'&&Number.isFinite(Date.parse(l))&&Number.isFinite(Date.parse(r)))return Date.parse(l)>Date.parse(r)?l:r;
    if(object(l)&&object(r)&&(object(b)||b===undefined)) {
      return Object.fromEntries([...new Set([...Object.keys(b||{}),...Object.keys(l),...Object.keys(r)])].map(k=>[k,merge(b?.[k],l[k],r[k],p+'/'+k)]).filter(([,v])=>v!==undefined));
    }
    if(Array.isArray(l)&&Array.isArray(r)&&(Array.isArray(b)||b===undefined)) {
      const arrays=[b||[],l,r];
      if(arrays.every(a=>a.every(v=>typeof v==='string'))){
        const values=[...new Set(arrays.flat())];
        return values.filter(v=>merge((b||[]).includes(v),l.includes(v),r.includes(v),p+'/'+v));
      }
      if(arrays.every(a=>a.every(v=>object(v)&&typeof v.id==='string')&&new Set(a.map(v=>v.id)).size===a.length)) {
        const [bm,lm,rm]=arrays.map(a=>Object.fromEntries(a.map(v=>[v.id,v])));
        return [...new Set([...Object.keys(rm),...Object.keys(lm),...Object.keys(bm)])].map(id=>merge(bm[id],lm[id],rm[id],p+'/'+id)).filter(v=>v!==undefined);
      }
    }
    conflicts.push(p);
    return structuredClone(resolution==='remote'?r:l);
  }
  const data={};
  for(const key of ['reports','courierNames','settings']) data[key]=merge(base?.[key],local?.[key],remote?.[key],'/'+key);
  return {data,conflicts};
}
