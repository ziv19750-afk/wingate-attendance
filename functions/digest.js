'use strict';
const {createHash}=require('node:crypto');
const schedule=require('./schedule.json');
const dateInIsrael=(now=new Date())=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Jerusalem'}).format(now);
const shift=(day,n)=>new Date(Date.parse(day+'T12:00:00Z')+n*86400000).toISOString().slice(0,10);
const dayOf=d=>new Date(d+'T12:00:00Z').getUTCDay();
const sunday=d=>shift(d,-dayOf(d));
const unique=xs=>Array.from(new Set(xs));
const key=(...xs)=>createHash('sha256').update(JSON.stringify(xs)).digest('hex');
function periods(week) {
  return schedule.flatMap((slots,d)=>slots.map(slot=>({...slot,date:shift(week,d),id:week+'_'+d+'_'+slot.id,slot:slot.id})));
}
function brief(today,access,preferences,docs,tasks=[],goals=[]){
  const lines=[],byId=new Map(docs.map(s=>[s.id,s]));
  const slots=unique(access.slots||[]);
  for(const w of [shift(sunday(today),-7),sunday(today)])for(const slot of periods(w)){
    if(!slots.includes(slot.slot)||slot.date>today||slot.date<shift(today,-7))continue;
    const s=byId.get(slot.id);
    if(s?.cancelled)continue;
    const state=!s?'ללא דיווח':s.completed===false?'טיוטה':'דווח';
    if(slot.date===today&&preferences.today)lines.push(slot.t+' · '+slot.n+' · '+state);
    if(slot.date<today&&preferences.missing&&(!s||s.completed===false))lines.push(slot.date+' · '+slot.n+' · '+state);
  }
  if(preferences.tasks&&access.meetings===true){
    const count=unique(tasks.flatMap(m=>(m.tasks||[]).filter(t=>!t.done).map(t=>m.id+'/'+t.id))).length;
    if(count)lines.push('משימות צוות פתוחות בישיבות מעטפת · '+count);
  }
  if(preferences.goals&&access.goals===true){
    const latest=new Map();
    for(const g of goals){
      const old=latest.get(g.player);
      if(!old||g.from>old.from||(g.from===old.from&&g.ts>old.ts))latest.set(g.player,g);
    }
    const count=unique([...latest.values()].flatMap(g=>(g.items||[]).filter(t=>t.check&&t.check<=today&&(!t.status||t.status==='open')).map(t=>g.id+'/'+t.id))).length;
    if(count)lines.push('יעדי צוות שמועד הבדיקה שלהם הגיע · '+count);
  }
  return lines;
}
function weekly(week,docs){
  const slots=periods(week), seen=new Map(), issues=[], staff=new Map(), players=new Map();
  const totals={approved:0,draft:0,missing:0,legacy:0,cancelled:0,check:0,present:0,expected:0,guests:0};
  const lines=[],problems=[];
  for(const x of docs){
    if(seen.has(x.id)){issues.push('מסמך חוזר '+x.id);if((seen.get(x.id).rev||0)>=(x.rev||0))continue}
    seen.set(x.id,x);
  }
  for(const slot of slots){
    const s=seen.get(slot.id);seen.delete(slot.id);
    const label=slot.date+' · '+slot.n;
    if(s?.cancelled){totals.cancelled++;continue}
    if(!s){totals.missing++;problems.push(label+' · ללא דיווח');continue}
    if(s.completed!==true){
      if(s.completed===false){totals.draft++;problems.push(label+' · טיוטה')}
      else {totals.legacy++;problems.push(label+' · דיווח ישן')}
      continue;
    }
    totals.approved++;
    const names=unique(s.roster||[]);
    const conflicts=names.filter(p=>s.present?.[p]&&s.absent?.[p]);
    if(!names.length||conflicts.length||names.some(p=>typeof p!=='string'||!p.trim())){
      totals.check++;issues.push(label+' · סגל חסר או סימון סותר, הוצא מהאחוזים');continue;
    }
    if(names.length!==s.roster.length)issues.push(label+' · כפילות בסגל נספרה פעם אחת');
    const coach=(s.coach||'').trim()||'ללא שיוך',r=staff.get(coach)||{n:0,present:0,expected:0};
    r.n++;staff.set(coach,r);
    for(const p of names){
      const inSession=!s.absent?.[p];
      const row=players.get(p)||{expected:0,present:0};
      players.set(p,row);row.expected++;row.present+=+inSession;
      totals.expected++;r.expected++;totals.present+=+inSession;r.present+=+inSession;
    }
    totals.guests+=unique((s.ext||[]).filter(e=>e.st!=='out').map(e=>String(e.n||'').trim().replace(/\s+/g,' ')).filter(n=>n&&!names.includes(n))).length;
  }
  for(const id of seen.keys())issues.push('מחוץ ללוח הקבוע · '+id);
  const rate=r=>r.expected?r.present+'/'+r.expected+' ('+Math.round(100*r.present/r.expected)+'%)':'אין מדגם';
  lines.push(week+' – '+shift(week,6),'נוכחות בסגל המאושר · '+rate(totals),
    'אושרו '+totals.approved+' מתוך '+(slots.length-totals.cancelled)+' אימונים שלא בוטלו',
    'טיוטות '+totals.draft+' · ללא דיווח '+totals.missing+' · דיווחים ישנים '+totals.legacy+' · בוטלו '+totals.cancelled,
    'הגעות נוספות מחוץ לסגל · '+totals.guests,'אימונים מאושרים שהוצאו מהחישוב · '+totals.check,
    'לפי מאמן בפועל');
  for(const [name,r] of staff)lines.push(name+' · '+r.n+' אימונים · '+rate(r));
  lines.push('לפי שחקן');
  for(const [name,r] of players)lines.push(name+' · '+rate(r));
  lines.push('להשלמת דיווח ובירור',...problems,...issues);
  if(!problems.length&&!issues.length)lines.push('אין פערים');
  return {lines,totals,issues};
}
module.exports={weekly,brief,periods,key,dateInIsrael,sunday,shift,dayOf};

// Sessions are keyed by the Sunday of the local training week, weekday and slot.
function reminders(now,docs,roster,coaches,recipients){
  const date=dateInIsrael(now),day=dayOf(date);
  const stamp=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Jerusalem',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(now);
  const [hour,min]=stamp.split(':').map(Number);
  const notices=[];
  for(const slot of periods(sunday(date)).filter(x=>x.date===date)){
    const [h,m]=slot.t.split('–')[0].split(':').map(Number);
    const elapsed=hour*60+min-h*60-m;
    if(elapsed<15||elapsed>=30)continue;
    const s=docs.find(x=>x.id===slot.id);
    if(s&&(s.cancelled||s.completed!==false))continue;
    const name=(s?.coach||roster.coaches?.[day+'_'+slot.slot]||'').trim();
    const eligible=coaches.filter(c=>!c.admin&&c.slots?.includes(slot.slot)&&(!name||c.name?.trim()===name));
    const email=eligible.length===1&&recipients.includes(eligible[0].id)?eligible[0].id:null;
    const text=slot.n+' · '+slot.t+(s?' · טיוטה ממתינה להשלמה ולאישור':' · טרם דווחה נוכחות');
    notices.push({email,id:slot.id,slot:slot.slot,text,managerText:text+' · '+(email?(eligible[0].name||email):'יש לבדוק שיוך מאמן או בחירת נמענים')});
  }
  return notices;
}
module.exports.reminders=reminders;
