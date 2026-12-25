'use strict';
// Node.js 18+. Run only with a trusted local copy of this application's index.html.
// Compile the inline script, but execute only selected definitions with in-memory fixtures.
const fs = require('node:fs');
const assert = require('node:assert/strict');
const {test} = require('node:test');
const {Script} = require('node:vm');
const html = fs.readFileSync(process.argv[2] || 'index.html', 'utf8');
function section(start, end) {
  const i = html.indexOf(start), j = html.indexOf(end, i + start.length);
  assert.ok(i >= 0 && j > i, 'Cannot locate ' + start);
  return html.slice(i,j);
}
const definitions = [
  section('function sesPlayers(', 'function slotPlayers('),
  section('const ymd=', 'let ui='),
  section('const sid=', 'const getW='),
  section('const evReason=', 'const getS='),
  section('const srvSes=', 'function setStatus('),
  section('const recorded=', 'const numbers=')
].join('\n');
const makeClient = new Function('db','EVENTS','players',`
  "use strict";
  const SCHED=[[{id:'test'}]],sessions={},me={name:'Coach'},myEmail='';
  const slotPlayers=()=>players,defCoach=()=>'',render=()=>{},errText=e=>e.code;
  const status=[],setStatus=(text,error)=>status.push({text,error});
  ${definitions}
  sessionOnline=rosterOnline=eventsOnline=true;
  return {sesChanges,applyChanges,save,blank,sessions,srvSes,tally,status,saveQ,retrySession,approvalToken};
`);
const A='בדיקה א', B='בדיקה ב', C='בדיקה ג', YES=true, NO='אחר', ILL='מחלה', CLEAR=null;
const client=(db=null,events=[])=>makeClient(db,events,[A,B,C]);
const {sesChanges,applyChanges,blank}=client();
const fresh=()=>({...blank('2030-01-06',0,'test'),coach:'Coach',rev:3,completed:false});
function edit(base, p, mark) {
  const x=structuredClone(base);
  delete x.absent[p];
  if (x.present) delete x.present[p];
  if (mark===YES) (x.present??={})[p]=true;
  else if (mark!==CLEAR) x.absent[p]=mark;
  if (x.present && !Object.keys(x.present).length) delete x.present;
  return x;
}
function check(x,p,expected,context='') {
  const a=Object.hasOwn(x.absent,p), h=Object.hasOwn(x.present||{},p);
  assert.ok(!(a&&h),context+' present and absent at once');
  assert.equal(a?x.absent[p]:h?x.present[p]:CLEAR,expected,context);
  if (x.present) assert.ok(Object.keys(x.present).length,'empty present map');
}
const merge=(before,after,server,approve=false)=>applyChanges(server,sesChanges(before,after),approve);
test('inline JavaScript parses without executing Firebase initialization',()=>{
  new Script(section('<script>','</script>').slice('<script>'.length));
});
for (const [first,last,label] of [[YES,NO,'absence'],[NO,YES,'presence']]) {
  test('parallel edits from blank, last save is '+label,()=>{
    const s=fresh();
    const firstWrite=merge(s,edit(s,A,first),s);
    const result=merge(s,edit(s,A,last),firstWrite);
    check(result,A,last);
    const c=client(); c.sessions[s.id]=result;
    assert.deepEqual(c.tally(result,{}),{total:3,here:+(last===YES),absent:+(last===NO),left:2});
  });
}
test('64 combinations of initial, intended and remote states, including no-op and clear',()=>{
  let count=0;
  const states=[CLEAR,YES,NO,ILL];
  for (const prev of states) for (const next of states) for (const saved of states) {
    const before=edit(fresh(),A,prev), after=edit(before,A,next);
    const server=edit(edit(before,A,saved),B,ILL);
    const result=merge(before,after,server);
    check(result,A,next===prev?saved:next,JSON.stringify({prev,next,saved}));
    check(result,B,ILL);
    count++;
  }
  assert.equal(count,64);
});
test('changing the reason supersedes a concurrent presence',()=>{
  const s=edit(fresh(),A,NO);
  check(merge(s,edit(s,A,ILL),edit(s,A,YES)),A,ILL);
});
test('clearing a mark supersedes a concurrent change',()=>{
  const s=edit(fresh(),A,YES);
  check(merge(s,edit(s,A,CLEAR),edit(s,A,ILL)),A,CLEAR);
});
test('bulk edit and a different coach editing another player keep all changes',()=>{
  const s=fresh(), local=edit(edit(s,A,YES),B,YES);
  const remote={...edit(edit(s,A,ILL),C,NO),coach:'Other',ext:[{n:'Guest',st:'in'}],
    away:{[C]:'Event'},custom:{n:12},cancelNote:'note'};
  const out=merge(s,local,remote);
  check(out,A,YES);check(out,B,YES);check(out,C,NO);
  for (const k of ['ext','away','coach','custom','cancelNote']) assert.deepEqual(out[k],remote[k]);
});
test('metadata-only changes leave legacy duplicates alone, explicit edits resolve them',()=>{
  const s={...edit(fresh(),A,ILL),present:{[A]:true}};
  const out=merge(s,{...s,coach:'Other'},s);
  assert.deepEqual(out.absent,s.absent);assert.deepEqual(out.present,s.present);
  check(merge(s,edit(s,A,YES),s),A,YES);
  check(merge(s,edit(s,A,ILL),s),A,ILL);
  check(merge(s,edit(s,A,CLEAR),s),A,CLEAR);
});
test('inconsistent new input uses the absence reason when both marks were added',()=>{
  const s=fresh();
  check(merge(s,{...edit(s,A,ILL),present:{[A]:true}},s),A,ILL);
});
test('replaying the same delta preserves inputs and the result',()=>{
  const s=fresh(),after=edit(s,A,YES),remote=edit(s,A,NO),ch=sesChanges(s,after);
  const snapshot=structuredClone([s,after,remote,JSON.stringify(ch)]);
  const out=applyChanges(remote,ch,false);
  assert.deepEqual(applyChanges(out,ch,false),out);
  assert.deepEqual([s,after,remote,JSON.stringify(ch)],snapshot);
});
test('an edit reopens an approved session and drops frozen approval fields',()=>{
  const s=fresh(), approved={...s,completed:true,completedBy:'Other',completedOn:'2030-01-06',roster:[A,B]};
  const out=merge(s,edit(s,A,NO),approved);
  assert.equal(out.completed,false);
  for (const k of ['completedBy','completedOn','roster']) assert.ok(!(k in out));
});
test('no change preserves approval and newer marks from the server',()=>{
  const s=fresh(), remote={...edit(s,B,ILL),completed:true,completedBy:'Other',roster:[A,B]};
  assert.deepEqual(merge(s,{...s,rev:4,ts:12},remote),remote);
});

// Minimal Firestore stand-in. A retry discards the first set and rereads the newer document.
function memoryDB(initial,intervening=null) {
  return {data:structuredClone(initial),attempts:0,doc:path=>path,
    async runTransaction(callback) {
      for (;;) {
        this.attempts++;
        const snapshot=structuredClone(this.data);
        let write;
        await callback({
          get:async ref=>({exists:!!snapshot,data:()=>snapshot}),
          set:(ref,doc)=>{assert.equal(ref,'sessions/'+doc.id);write=structuredClone(doc)}
        });
        if (intervening && this.attempts===1) {this.data=structuredClone(intervening);continue}
        assert.ok(write);this.data=write;return;
      }
    }};
}
function seed(c,s){c.sessions[s.id]=structuredClone(s);c.srvSes[s.id]=structuredClone(s)}
test('save() on two stale clients advances rev twice and keeps unrelated data',async()=>{
  const s=fresh(), db=memoryDB(s), one=client(db), two=client(db);
  seed(one,s);seed(two,s);
  await one.save(edit(edit(s,A,YES),B,YES));
  await two.save(edit(s,A,ILL));
  check(db.data,A,ILL);check(db.data,B,YES);
  assert.equal(db.data.rev,5);assert.deepEqual(two.sessions[s.id],db.data);
});
test('save() optimistic result and transaction retry converge on one status',async()=>{
  const s=fresh(), remote={...edit(edit(s,A,NO),B,ILL),rev:4};
  const db=memoryDB(s,remote), c=client(db);seed(c,s);
  const done=c.save(edit(s,A,YES));check(c.sessions[s.id],A,YES);
  await done;
  assert.equal(db.attempts,2);assert.equal(db.data.rev,5);
  check(db.data,A,YES);check(db.data,B,ILL);assert.deepEqual(c.sessions[s.id],db.data);
});
test('save() serialized fast clicks on one client retain the final choice',async()=>{
  const s=fresh(), db=memoryDB(null), c=client(db);
  const first=c.save(edit({...s,rev:0},A,YES));
  const second=c.save(edit(c.sessions[s.id],A,NO));
  await Promise.all([first,second]);assert.equal(db.data.rev,2);check(db.data,A,NO);
  assert.deepEqual(c.sessions[s.id],db.data);
});
test('approval freezes event absence and roster, retaining explicit presence override',async()=>{
  const s=edit(fresh(),B,YES), db=memoryDB(s);
  const c=client(db,[{from:s.week,players:[A,B],title:'Event',kind:'camp'}]);seed(c,s);
  await c.save(structuredClone(s),{approve:true});
  check(db.data,A,'מחנה אימונים');check(db.data,B,YES);
  assert.equal(db.data.completed,true);assert.equal(db.data.completedBy,'Coach');
  assert.deepEqual(db.data.roster,[A,B,C]);assert.deepEqual(db.data.away,{[A]:'Event'});
});
test('simulated permission denial retains explicitly unsaved marking',async()=>{
  const s=edit(fresh(),A,ILL),db=memoryDB(s);
  db.runTransaction=async()=>{throw Object.assign(new Error('simulated'),{code:'permission-denied'})};
  const c=client(db);seed(c,s);await c.save(edit(s,A,YES));
  assert.deepEqual(db.data,s);check(c.sessions[s.id],A,YES);assert.equal(c.saveQ[s.id].n,1);assert.equal(c.saveQ[s.id].failed,true);assert.equal(c.status.at(-1).error,true);
});
test('duplicate guests and roster overlap count once without changing saved records',()=>{
  const c=client(), s={...fresh(),completed:true,roster:[A,B,A],absent:{[B]:ILL},
    ext:[{n:A},{n:C},{n:' '+C+' '},{n:'Guest',st:'out'},{n:'Guest',st:'out'}]};
  const snapshot=structuredClone(s);
  c.sessions[s.id]=s;
  assert.deepEqual(c.tally(s,{}),{total:4,here:2,absent:2,left:0});
  assert.deepEqual(s,snapshot);
});

test('concurrent guest additions and updates merge, with no schema additions',async()=>{
  const s={...fresh(),ext:[{n:'Original',st:'in'}]},db=memoryDB(s),a=client(db),b=client(db);
  seed(a,s);seed(b,s);
  await a.save({...s,ext:[...s.ext,{n:'Alpha',st:'in'}]});
  await b.save({...s,ext:[{n:'Original',st:'out'},{n:'Beta',st:'in'}]});
  assert.deepEqual(db.data.ext,[{n:'Original',st:'out'},{n:'Alpha',st:'in'},{n:'Beta',st:'in'}]);
  assert.equal(db.data.rev,s.rev+2);assert.ok(!('guests' in db.data));
});
test('guest removal preserves concurrent unrelated additions and replay is idempotent',()=>{
  const s={...fresh(),ext:[{n:'Original',st:'in'}]},after={...s,ext:[]},cur={...s,ext:[...s.ext,{n:'New',st:'in'}]};
  const ch=sesChanges(s,after),result=applyChanges(cur,ch,false);
  assert.deepEqual(result.ext,[{n:'New',st:'in'}]);assert.deepEqual(applyChanges(result,ch,false),result);
});
test('duplicate, blank or normalized-colliding guest names cannot overwrite the array',()=>{
  const s={...fresh(),ext:[{n:'Guest',st:'in'}]},after={...s,ext:[...s.ext,{n:' Guest ',st:'out'}]};
  assert.throws(()=>sesChanges(s,after),e=>e.code==='session-conflict');
  assert.throws(()=>sesChanges(s,{...s,ext:[{n:'  ',st:'in'}]}),e=>e.code==='session-conflict');
  const updated={...s,ext:[{n:'Guest',st:'out'}]},removal={...s,ext:[]};
  assert.throws(()=>applyChanges(updated,sesChanges(s,removal),false),e=>e.code==='session-conflict');
  assert.equal(applyChanges(after,sesChanges(s,edit(s,A,YES)),false).ext.length,2);
});
test('approval rejects unseen attendance, cancellation and deletion in a transaction',async()=>{
  const s=fresh();
  for(const other of [{...edit(s,A,YES),rev:4},{...s,cancelled:true,rev:4},null]){
    let writes=0;
    const db={doc:path=>path,runTransaction:async fn=>fn({get:async()=>({exists:!!other,data:()=>other}),set:()=>writes++})};
    const c=client(db);seed(c,s);
    assert.equal(await c.save(structuredClone(s),{approve:true}),false);
    assert.equal(writes,0);assert.equal(c.saveQ[s.id].failed,true);assert.equal(c.status.at(-1).error,true);
  }
});
test('approval rejects a stale displayed token without issuing a write',async()=>{
  const s=fresh(),db=memoryDB(s),c=client(db);seed(c,s);
  const stale=c.approvalToken(s,{id:'test'});
  c.sessions[s.id]={...edit(s,A,YES),rev:s.rev+1};
  assert.equal(await c.save(structuredClone(c.sessions[s.id]),{approve:true,token:stale}),false);
  assert.equal(db.attempts,0);assert.equal(c.status.at(-1).error,true);
});
test('an initially failed write followed by later queued mark retries without losing either',async()=>{
  const s=fresh(),db=memoryDB(s),c=client(db);seed(c,s);
  const real=db.runTransaction.bind(db);db.runTransaction=async()=>{throw Error('offline')};
  await Promise.all([c.save(edit(s,A,YES)),c.save(edit(c.sessions[s.id],B,NO))]);
  assert.equal(c.saveQ[s.id].n,2);check(c.sessions[s.id],A,YES);check(c.sessions[s.id],B,NO);
  db.runTransaction=real;assert.equal(await c.retrySession(s.id),true);
  check(db.data,A,YES);check(db.data,B,NO);assert.equal(db.data.rev,s.rev+2);assert.ok(!c.saveQ[s.id]);
});
test('ambiguous acknowledged-lost transaction retry does not duplicate writes',async()=>{
  const s=fresh(),db=memoryDB(s),c=client(db);seed(c,s);let writes=0;
  db.runTransaction=async fn=>{
    await fn({get:async()=>({exists:true,data:()=>db.data}),set:(ref,x)=>{db.data=structuredClone(x);writes++}});
    if(writes===1&&db.data.rev===s.rev+1&&!db.failed){db.failed=true;throw Error('lost ack')}
  };
  await c.save(edit(s,A,YES));assert.equal(c.saveQ[s.id].failed,true);
  assert.equal(await c.retrySession(s.id),true);assert.equal(writes,1);assert.equal(db.data.rev,s.rev+1);check(c.sessions[s.id],A,YES);
});
test('retry does not overwrite another coach’s conflicting mark',async()=>{
  const s=fresh(),db=memoryDB(s),c=client(db);seed(c,s);
  db.runTransaction=async()=>{throw Error('offline')};await c.save(edit(s,A,YES));
  db.data={...edit(s,A,NO),rev:s.rev+1};let writes=0;
  db.runTransaction=async fn=>fn({get:async()=>({exists:true,data:()=>db.data}),set:()=>writes++});
  assert.equal(await c.retrySession(s.id),false);assert.equal(writes,0);check(db.data,A,NO);check(c.sessions[s.id],A,YES);assert.equal(c.saveQ[s.id].n,1);
});
