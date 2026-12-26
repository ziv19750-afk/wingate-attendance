const fs=require('node:fs'),{test}=require('node:test'),assert=require('node:assert/strict');
const html=fs.readFileSync(process.argv[2]||'index.html','utf8');
function section(start,end){const i=html.indexOf(start),j=html.indexOf(end,i);assert.ok(i>=0&&j>i);return html.slice(i,j)}
const setup=Function(`
  const sessions={},status=[],me={name:'Coach'},unsub={},listeners={};
  const errText=e=>e.message,render=()=>{},safeRender=()=>{},setRoster=()=>{},setStatus=(text,error)=>status.push({text,error});
  let rosterReady,evReady,EVENTS;
  const ref=name=>({onSnapshot:(options,fn)=>{listeners[name]=fn;return ()=>{}}});
  const db={doc:ref,collection:ref};
  ${section('const sid=', 'const getW=')}
  ${section('const srvSes=', 'function setStatus(')}
  ${section('function subscribe(q)', 'function subscribeList(')}
  ${section('function subscribeEvents()', 'function subscribeInj(')}
  ${section('function editItems(', 'function openTasks(')}
  subscribe(ref('sessions'));subscribeRoster();subscribeEvents();
  const emit=(list=[],metadata={})=>listeners.sessions({docs:list.map(x=>({id:x.id,data:()=>x})),metadata});
  const ready=()=>{listeners['config/roster']({exists:true,data:()=>({})});listeners.events({docs:[]})};
  return {emit,ready,save,status,sessions,db,resetSessionSync,editItems,editOne,listeners,saveQ,retrySession};
`);
const s={id:'2030-01-06_0_mb',week:'2030-01-06',slot:'mb',day:0,ext:[],absent:{},coach:'A',completed:false,rev:1};
test('cached or pending snapshots cannot claim server sync, reconnection restores it',async()=>{
  const c=setup();c.ready();
  for(const metadata of [{fromCache:true},{hasPendingWrites:true}]){
    c.emit([s],metadata);assert.ok(!c.status.at(-1).text.includes('✓'));
    await c.save({...s,present:{a:true}},{approve:true});assert.equal(c.status.at(-1).error,true);
  }
  c.emit([s]);assert.match(c.status.at(-1).text,/✓/);
});
test('approval waits for roster and event sources',async()=>{
  const c=setup();c.emit([s]);await c.save({...s},{approve:true});assert.equal(c.status.at(-1).error,true);
  c.ready();assert.match(c.status.at(-1).text,/✓/);
});
test('a pending mark survives an equal revision from another client and accepts a newer result',async()=>{
  const c=setup();c.emit([s]);c.ready();
  c.db.runTransaction=async fn=>{
    c.emit([{...s,rev:2,absent:{b:'x'}}]);assert.ok(c.sessions[s.id].present.a);
    await fn({get:async()=>({exists:true,data:()=>s}),set:()=>{}});
    c.emit([{...s,rev:3,present:{a:true,b:true}}]);
  };
  await c.save({...s,present:{a:true}});assert.equal(c.sessions[s.id].rev,3);assert.equal(c.sessions[s.id].present.b,true);
});
test('failed queued writes remain unsaved and can be explicitly retried',async()=>{
  const c=setup();c.emit([s]);c.ready();let calls=0;
  c.db.runTransaction=async()=>{calls++;throw Error('offline')};
  await Promise.all([c.save({...s,present:{a:true}}),c.save({...s,present:{a:true,b:true}})]);
  assert.equal(calls,1);assert.deepEqual(c.sessions[s.id].present,{a:true,b:true});
  assert.equal(c.saveQ[s.id].n,2);assert.equal(c.saveQ[s.id].failed,true);
  c.emit([{...s,rev:1}]);assert.deepEqual(c.sessions[s.id].present,{a:true,b:true});
  await c.save({...s,present:{b:true}});assert.equal(calls,1);
  let stored=s;c.db.runTransaction=async fn=>{calls++;await fn({get:async()=>({exists:true,data:()=>stored}),set:(ref,x)=>stored=x})};
  assert.equal(await c.retrySession(s.id),true);assert.equal(calls,3);assert.deepEqual(c.sessions[s.id].present,{a:true,b:true});
  assert.equal(c.saveQ[s.id],undefined);
});
test('role change drops queued writes and ignores old snapshots',async()=>{
  const c=setup();c.emit([s]);c.ready();let calls=0;c.db.runTransaction=async()=>{calls++};
  const saved=c.save({...s,present:{a:true}});c.resetSessionSync();delete c.sessions[s.id];c.emit([s]);await saved;
  assert.equal(calls,0);assert.deepEqual(c.sessions,{});
});
test('task and goal updates merge with newer siblings and never restore deleted items',async()=>{
  const c=setup();c.emit([]);c.ready();
  for(const field of ['tasks','items']){
    let rows=[{id:'a'},{id:'b',other:true}];
    c.db.runTransaction=fn=>fn({get:async()=>({exists:true,data:()=>({[field]:rows})}),update:(r,x)=>rows=x[field]});
    await c.editItems('example',field,list=>c.editOne(list,'a',{done:true}));
    assert.deepEqual(rows,[{id:'a',done:true},{id:'b',other:true}]);
    await assert.rejects(c.editItems('example',field,list=>c.editOne(list,'c',{done:true})));
  }
});
test('a late snapshot without a just-created session does not undo the first mark',async()=>{
  const c=setup();c.emit([]);c.ready();
  c.db.runTransaction=async fn=>{await fn({get:async()=>({exists:false,data:()=>undefined}),set:()=>{}})};
  const {rev,...fresh}=s;
  await c.save({...fresh,present:{a:true}});assert.equal(c.sessions[s.id]?.present?.a,true);
  c.emit([]);assert.equal(c.sessions[s.id]?.present?.a,true);
});
test('a late snapshot with an older revision does not undo a saved mark; newer revisions still apply',async()=>{
  const c=setup();c.emit([s]);c.ready();
  c.db.runTransaction=async fn=>{await fn({get:async()=>({exists:true,data:()=>s}),set:()=>{}})};
  await c.save({...s,present:{b:true}});assert.equal(c.sessions[s.id].present.b,true);
  c.emit([s]);assert.equal(c.sessions[s.id]?.present?.b,true);
  c.emit([{...s,rev:3,present:{b:true,c:true}}]);assert.equal(c.sessions[s.id].present.c,true);
});
