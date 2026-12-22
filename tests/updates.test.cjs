'use strict';
const assert=require('node:assert/strict'),{test}=require('node:test'),fs=require('node:fs');
const {brief,weekly,key,sunday,periods,dateInIsrael,shift}=require('../functions/digest');
const now=new Date(),date=dateInIsrael(now),week=sunday(date),prior=shift(week,-7);
const email='coach@example.test',manager='admin@example.test';
function environment(){
  const data=new Map(),push=[],db={};let queue=Promise.resolve();
  const get=path=>({exists:data.has(path),data:()=>structuredClone(data.get(path)),id:path.split('/').at(-1)});
  const ref=path=>({path,get:async()=>get(path),set:async(x,o)=>data.set(path,{...(o?.merge?data.get(path):{}),...x}),
    update:async x=>data.set(path,{...data.get(path),...x}),collection:k=>collection(path+'/'+k)});
  const collection=path=>({doc:k=>ref(path+'/'+k),get:async()=>({docs:[...data.keys()].filter(k=>k.startsWith(path+'/')&&!k.slice(path.length+1).includes('/')).map(get)}),
    orderBy(){return this},limit(){return this},where(k,o,v){return {get:async()=>({docs:(await this.get()).docs.filter(d=>d.data()[k]===v)})}}});
  Object.assign(db,{doc:ref,collection,runTransaction:fn=>{
    const next=queue.then(()=>fn({get:r=>r.get(),create:(r,x)=>{assert.ok(!data.has(r.path));data.set(r.path,x)}}));
    queue=next.catch(()=>{});return next;
  }});
  const fake={
    'firebase-admin/app':{initializeApp(){}},'firebase-admin/firestore':{getFirestore:()=>db},
    'firebase-admin/messaging':{getMessaging:()=>({send:async x=>{push.push(x);if(x.token==='fail')throw Error('unknown')}})},
    'firebase-functions/v2/https':{onCall:fn=>fn,HttpsError:Error},'firebase-functions/v2/scheduler':{onSchedule:(opt,fn)=>fn},
    'firebase-functions/params':{defineString:()=>({value:()=>manager})},'./digest':require('../functions/digest')
  };
  const api={};
  Function('exports','require',fs.readFileSync('functions/index.js','utf8'))(api,name=>fake[name]);
  data.set('access/'+email,{slots:['mb']});data.set('access/'+manager,{admin:true});
  const call=(who,d)=>api.coachUpdates({auth:{token:{email:who,email_verified:true}},data:d});
  return {data,push,api,call};
}
const event={scheduleTime:now.toISOString()};
const message={action:'message',recipients:[email,email],text:'test notice'};
test('Israel local date crosses the UTC date boundary',()=>assert.equal(dateInIsrael(new Date('2026-12-19T22:30:00Z')),'2026-12-20'));
test('one record per session, one count per roster member, guests separately',()=>{
  const [a,b,c,d,e]=periods(prior);
  const x={...a,completed:true,roster:['a','a','b'],absent:{a:'other'},ext:[{n:'a'},{n:'c'},{n:'c'}]};
  const r=weekly(prior,[x,x,{...b,completed:false},{...c,cancelled:true},{...d},{...e,completed:true,roster:['a'],absent:{a:'x'},present:{a:true}}]);
  assert.deepEqual(r.totals,{approved:2,draft:1,cancelled:1,legacy:1,missing:periods(prior).length-5,expected:2,present:1,guests:1,check:1});
  assert.equal(r.issues.length,3);
});
test('brief respects slot, filters, cancelled sessions and section permissions',()=>{
  const a={slots:['mb','mb']},p={today:true,tasks:true,goals:true};
  const tasks=[{id:'1',tasks:[{id:'2',done:false}]}],goals=[{id:'3',player:'a',items:[{id:'4',check:week}]}];
  assert.equal(brief(week,a,p,[],tasks,goals).length,1);
  assert.equal(brief(week,{...a,meetings:true,goals:true},p,[],tasks,goals).length,3);
  assert.equal(brief(week,a,p,[{id:week+'_0_mb',cancelled:true}]).length,0);
});
test('only designated manager can configure and broadcast, revoked users cannot read',async()=>{
  const {data,call}=environment();await assert.rejects(call(email,message));
  data.set('access/'+email,{admin:true});await assert.rejects(call(email,message));
  data.delete('access/'+email);await assert.rejects(call(email,{action:'read'}));
});
test('double click and parallel retries claim one entry and one generic push',async()=>{
  const {call,push}=environment();await call(email,{action:'device',device:'x'.repeat(60)});
  await Promise.all([call(manager,message),call(manager,message)]);
  assert.equal(push.length,1);assert.ok(!JSON.stringify(push).includes(message.text));
  assert.equal((await call(email,{action:'read'})).messages.length,1);
});
test('no push opt-in still keeps the in-app entry',async()=>{
  const {call,push}=environment();assert.equal((await call(manager,message)).inbox,1);assert.equal(push.length,0);
});
test('uncertain delivery is not blindly repeated',async()=>{
  const {call,push,data}=environment();data.set('coachInbox/'+key(email),{device:'fail'});
  assert.equal((await call(manager,message)).unconfirmed,1);assert.equal((await call(manager,message)).duplicate,1);assert.equal(push.length,1);
});
test('automations default off, repeated runs create one notice per kind and one weekly record',async()=>{
  const {data,push,call,api}=environment();
  for(const who of [email,manager])await call(who,{action:'device',device:who.repeat(3)});
  await api.coachMorning(event);await api.managerWeek(event);assert.equal(push.length,0);
  await call(manager,{action:'policy',recipients:[email,email],daily:true,weekly:true,missing:true});
  for(let n=0;n<2;n++){await api.coachMorning(event);await api.managerWeek(event)}
  assert.deepEqual(push.map(p=>p.data.kind),['daily','weekly']);
  assert.equal([...data.keys()].filter(p=>p.includes('/reports/')).length,1);
  assert.equal((await call(email,{action:'read'})).weekly,undefined);
  assert.ok((await call(manager,{action:'read'})).weekly.length>0);
});
test('removed daily access suppresses scheduled messages',async()=>{
  const {data,push,api,call}=environment();
  await call(manager,{action:'policy',recipients:[email],daily:true,missing:true});
  data.delete('access/'+email);await api.coachMorning(event);assert.equal(push.length,0);
  assert.equal([...data.keys()].filter(p=>p.includes('/entries/')).length,0);
});
const {reminders}=require('../functions/digest');
test('first nudge due 15 minutes after start in Israel, correct default coach, no cancelled or approved nudges',()=>{
  const coaches=[{id:email,name:'A',slots:['mb']},{id:'other',name:'B',slots:['mb']}];
  const due=(minutes,docs=[],roster={coaches:{'0_mb':'A'}})=>reminders(new Date(Date.UTC(2026,11,20,7,15+minutes)),docs,roster,coaches,[email,'other']);
  assert.equal(due(14).length,0);const [notice]=due(15);assert.equal(notice.email,email);
  assert.equal(due(15,[],{})[0].email,null);
  assert.equal(due(15,[{id:notice.id,completed:true}]).length,0);
  assert.equal(due(15,[{id:notice.id,cancelled:true}]).length,0);
  assert.equal(due(15,[{id:notice.id,completed:false,coach:'B'}])[0].email,'other');
  assert.equal(due(30).length,0);
});
test('repeated reminders reach manager and assigned coach once, retro approval clears both lists',async()=>{
  const {call,data,api,push}=environment();
  for(const who of [manager,email])await call(who,{action:'device',device:who.repeat(4)});
  await call(manager,{action:'policy',recipients:[email],nudge:true});
  const t=Date.parse('2026-12-20T07:30:00Z');
  const originalDate=global.Date;
  try{
    global.Date=class extends originalDate{constructor(...args){super(...(args.length?args:[t]))}static now(){return t}};
    for(const n of [0,5,10])await api.attendanceNudge({scheduleTime:new Date(t+60000*n).toISOString()});
    assert.deepEqual(push.map(x=>x.data.kind),['reminder','missing']);
    for(const who of [manager,email])assert.equal((await call(who,{action:'read'})).pending.length,1);
    data.set('sessions/2026-12-20_0_mb',{completed:true});
    for(const who of [manager,email])assert.equal((await call(who,{action:'read'})).pending.length,0);
  }finally{global.Date=originalDate}
});
