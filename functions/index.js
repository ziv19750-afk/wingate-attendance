'use strict';
const {initializeApp}=require('firebase-admin/app');
const {getFirestore}=require('firebase-admin/firestore');
const {getMessaging}=require('firebase-admin/messaging');
const {onCall,HttpsError}=require('firebase-functions/v2/https');
const {onSchedule}=require('firebase-functions/v2/scheduler');
const {defineString}=require('firebase-functions/params');
const {weekly,brief,key,dateInIsrael,sunday,shift}=require('./digest');
initializeApp();
const db=getFirestore(), manager=defineString('WINGATE_MANAGER_EMAIL');
const boss=()=>manager.value().trim().toLowerCase();
const access=email=>db.collection('access').doc(email).get().then(s=>s.data());
const account=email=>db.collection('coachInbox').doc(key(email));
const prefs=db.doc('coachConfig/updates');
const policy=async()=> (await prefs.get()).data()||{daily:false,weekly:false,recipients:[]};
const rows=async ref=>(await ref.get()).docs.map(s=>({...s.data(),id:s.id}));
const weekData=w=>rows(db.collection('sessions').where('week','==',w));
const deny=()=>{throw new HttpsError('permission-denied','אין הרשאה')};
const valid=(v)=>{if(!v)throw new HttpsError('invalid-argument','פרטים לא תקינים')};
const manageable=async()=> (await rows(db.collection('access'))).filter(x=>x.admin!==true).map(x=>({email:x.id,name:x.name||x.id}));
async function currentBrief(email,a,p,date){
  if(!p.daily||!p.recipients?.includes(email)||a.admin===true)return [];
  const w=sunday(date);
  const [week,prev,meet,goals]=await Promise.all([weekData(w),weekData(shift(w,-7)),
    a.meetings&&p.tasks?rows(db.collection('meetings')):[],a.goals&&p.goals?rows(db.collection('goals')):[]]);
  return brief(date,a,p,[...prev,...week],meet,goals);
}
// Claim once before an external side effect. An uncertain send is never repeated automatically.
async function deliver(email,kind,period,text=''){
  const a=await access(email);
  if(!a||(['weekly','missing'].includes(kind)?(email!==boss()||a.admin!==true):a.admin===true))return 'skipped';
  if(kind==='missing'||kind==='reminder'){
    if(kind==='reminder'&&!a.slots?.includes(period.split('_')[2]))return 'skipped';
    const s=(await db.collection('sessions').doc(period).get()).data();
    if(s&&(s.cancelled||s.completed!==false))return 'skipped';
  }
  const id=key(email,kind,period,kind==='message'?text:''),box=account(email),ref=box.collection('entries').doc(id);
  const claim=await db.runTransaction(async tx=>{
    if((await tx.get(ref)).exists)return null;
    if(kind==='missing'||kind==='reminder'){
      const live=(await tx.get(db.collection('sessions').doc(period))).data();
      if(live&&(live.cancelled||live.completed!==false))return null;
    }
    const device=(await tx.get(box)).data()?.device||'';
    tx.create(ref,{kind,period,text,created:Date.now(),state:device?'claimed':'inbox'});
    return {device};
  });
  if(!claim)return 'duplicate';
  if(!claim.device)return 'inbox';
  let state='accepted';
  try{
    await getMessaging().send({token:claim.device,data:{noticeId:id,kind},webpush:{headers:{TTL:'14400'}}});
  }catch(e){state='unconfirmed'}
  await ref.update({state});return state;
}
exports.coachUpdates=onCall(async req=>{
  const email=req.auth?.token?.email?.trim().toLowerCase();
  if(!email||email.includes('/')||!req.auth.token.email_verified)deny();
  const a=await access(email);if(!a)deny();
  const admin=email===boss()&&a.admin===true,box=account(email),d=req.data||{},today=dateInIsrael();
  if(d.action==='device'){
    valid(typeof d.device==='string'&&d.device.length<=4096&&(!d.device||d.device.length>30));
    await box.set({device:d.device},{merge:true});return {ok:true};
  }
  if(d.action==='read'){
    const p=await policy();
    const entries=await rows(box.collection('entries').orderBy('created','desc').limit(30));
    const messages=entries.filter(x=>x.kind==='message'&&x.period>=shift(today,-30)).map(x=>({date:x.period,text:x.text}));
    const data={messages,admin,brief:await currentBrief(email,a,p,today)};
    data.pending=[];
    for(const entry of entries.filter(e=>e.kind===(admin?'missing':'reminder'))){
      const [week,d,slot]=entry.period.split('_');
      if(!admin&&(!a.slots?.includes(slot)||!p.nudge||!p.recipients?.includes(email)))continue;
      const record=(await db.collection('sessions').doc(entry.period).get()).data();
      if(record&&(record.cancelled||record.completed!==false))continue;
      data.pending.push({key:entry.period,text:shift(week,+d)+' · '+entry.text});
    }
    if(admin){
      data.coaches=await manageable();data.policy=p;
      const w=shift(sunday(today),-7);
      data.weekly=weekly(w,await weekData(w)).lines;
      const archive=await account(email).collection('reports').doc(w).get();
      if(archive.exists)data.archive=archive.data().lines;
      data.latest=entries.filter(x=>x.kind==='weekly').slice(0,4).map(x=>({period:x.period,state:x.state}));
    }
    return data;
  }
  if(!admin)deny();
  const allowed=new Set((await manageable()).map(c=>c.email));
  valid(Array.isArray(d.recipients)&&d.recipients.every(email=>allowed.has(email)));
  const recipients=[...new Set(d.recipients)];
  if(d.action==='policy'){
    const obj={recipients};
    for(const k of ['daily','weekly','nudge','today','missing','tasks','goals'])obj[k]=d[k]===true;
    await prefs.set(obj);return {ok:true};
  }
  valid(d.action==='message'&&typeof d.text==='string'&&d.text.trim()&&d.text.length<=700&&recipients.length);
  const counts={};
  for(const to of recipients){
    const state=await deliver(to,'message',today,d.text.trim());
    counts[state]=(counts[state]||0)+1;
  }
  return counts;
});
const timer=schedule=>({schedule,timeZone:'Asia/Jerusalem',retryCount:2});
exports.coachMorning=onSchedule(timer('0 7 * * *'),async event=>{
  const date=dateInIsrael(new Date(event.scheduleTime)),p=await policy();
  if(!p.daily||date!==dateInIsrael()||!(await access(boss()))?.admin)return;
  for(const email of new Set(p.recipients||[])){
    const a=await access(email);
    if(a&&(await currentBrief(email,a,p,date)).length)await deliver(email,'daily',date);
  }
});
exports.managerWeek=onSchedule(timer('0 8 * * 0'),async event=>{
  const date=dateInIsrael(new Date(event.scheduleTime)),p=await policy();
  if(!p.weekly||date!==dateInIsrael()||(await access(boss()))?.admin!==true)return;
  const week=shift(sunday(date),-7);
  const report=weekly(week,await weekData(week));
  const ref=account(boss()).collection('reports').doc(week);
  await db.runTransaction(async tx=>{if(!(await tx.get(ref)).exists)tx.create(ref,{week,generated:Date.now(),...report})});
  await deliver(boss(),'weekly',week);
});
exports.attendanceNudge=onSchedule(timer('*/5 7-19 * * 0-5'),async event=>{
  const now=new Date(event.scheduleTime),date=dateInIsrael(now);
  if(date!==dateInIsrael()||Math.abs(Date.now()-now.getTime())>15*60000)return;
  const p=await policy();
  if(!p.nudge||(await access(boss()))?.admin!==true)return;
  const {reminders}=require('./digest');
  if(!reminders(now,[],{},[],[]).length)return;
  const [sessions,roster,coaches]=await Promise.all([weekData(sunday(date)),db.doc('config/roster').get(),rows(db.collection('access'))]);
  for(const item of reminders(now,sessions,roster.data()||{},coaches,p.recipients||[])){
    if(item.email)await deliver(item.email,'reminder',item.id,item.text);
    await deliver(boss(),'missing',item.id,item.managerText);
  }
});
