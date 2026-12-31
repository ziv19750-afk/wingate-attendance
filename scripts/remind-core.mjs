// Pure logic: who should be reminded now. No network, nothing is printed, no personal data is stored.
const TZ='Asia/Jerusalem';
export function clock(now){
  const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:TZ,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(now).map(x=>[x.type,x.value]));
  const date=`${p.year}-${p.month}-${p.day}`,d=new Date(date+'T00:00:00Z'),day=d.getUTCDay();
  d.setUTCDate(d.getUTCDate()-day);
  return {date,day,week:d.toISOString().slice(0,10),min:+p.hour*60+ +p.minute};
}
const mins=(t,i)=>{const m=String(t||'').split('–')[i]?.trim().match(/^(\d{1,2}):(\d{2})/);return m?+m[1]*60+ +m[2]:null};
// marked and approved, cancelled, or saved before approval existed
const done=s=>!!s&&(s.cancelled===true||s.completed!==false);
export function coachesOf(name,slot,access){
  const first=s=>s.split(/\s+/)[0],same=(a,b)=>a===b||a===first(b)||first(a)===b;
  const can=access.filter(a=>a.admin===true||(a.slots||[]).includes(slot));
  if(!name){const only=can.filter(a=>a.admin!==true);return only.length===1?only:[]}
  const out=new Map();
  for(const part of name.split(/[\/,+&]/).map(s=>s.trim()).filter(Boolean)){
    const exact=can.filter(a=>String(a.name||'').trim()===part),hit=exact.length?exact:can.filter(a=>same(part,String(a.name||'').trim()));
    if(hit.length===1)out.set(hit[0].email,hit[0]); // two people with the same first name: do not guess
  }
  return [...out.values()];
}
/* Returns [{key,to:[email],title,body,sid}]. `sent` holds keys already handled.
   First reminder: from 15 minutes after the start until an hour after the end (the free scheduler can be late).
   Closing reminder: from 20:15, on Friday from 12:00; each coach gets one, managers get the list. */
export function plan(now,schedule,sessions,regular,access,sent){
  const {date,day,week,min}=clock(now),out=[],slots=schedule[day]||[];
  if(!slots.length)return out;
  const close=day===5?[720,870]:[1215,1365];
  const open=slots.map(x=>({...x,sid:`${week}_${day}_${x.id}`})).filter(x=>!done(sessions[x.sid]))
    .map(x=>({...x,draft:!!sessions[x.sid],who:coachesOf(String(sessions[x.sid]?.coach||regular?.[day+'_'+x.id]||'').trim(),x.id,access)}));
  if(min<close[0])for(const x of open){
    const a=mins(x.t,0),b=mins(x.t,1);
    if(a==null||b==null||min<a+15||min>b+60||sent.has(x.sid+':1')||!x.who.length)continue;
    out.push({key:x.sid+':1',to:x.who.map(w=>w.email),sid:x.sid,title:x.draft?'האימון סומן ועוד לא אושר':'חסר סימון נוכחות',body:`${x.n}, ${x.t}. לחיצה פותחת את האימון.`});
  }
  if(min>=close[0]&&min<=close[1]&&!sent.has(date+':2')&&open.length){
    const per=new Map();
    for(const x of open)for(const w of x.who){if(!per.has(w.email))per.set(w.email,[]);per.get(w.email).push(x)}
    const boss=access.filter(a=>a.admin===true);
    for(const [email,l] of per)if(!boss.some(b=>b.email===email))out.push({key:date+':2',to:[email],sid:l[0].sid,title:l.length===1?'נשאר אימון אחד לאשר היום':`נשארו ${l.length} אימונים לאשר היום`,body:l.map(x=>x.n).join(' · ')});
    out.push({key:date+':2',to:boss.map(b=>b.email),sid:'',title:open.length===1?'אימון אחד לא אושר היום':`${open.length} אימונים לא אושרו היום`,
      body:open.map(x=>`${x.n}: ${x.who.map(w=>w.name||'ללא שם').join(' / ')||'לא רשום מאמן'}`).join(' · ').slice(0,400)});
  }
  return out;
}
