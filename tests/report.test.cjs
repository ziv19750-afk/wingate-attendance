const fs=require('fs'),assert=require('node:assert/strict');
const html=fs.readFileSync(process.argv[2],'utf8');
function src(a,b){const start=html.indexOf(a),end=html.indexOf(b,start);assert(start>=0&&end>start);return html.substring(start,end)}
const defs=[
  src("function sesPlayers(","function slotPlayers("),
  src("const ymd=","let ui="),
  src("const sid=","const isReg="),
  src("function countOf(","/* ---------- permissions"),
  src("function reportable(","function alerts("),
  src("const isFitId=","function patterns("),
  src("function apprState(","function tilesFor(").split('\n')[0],
  src("function apprSummary(","function renderRep("),
  src("const recorded=","const numbers=")
].join('\n');
const result=Function('Date',`
const names=['א','ב','ג','ד'], slotPlayers=()=>names,visPlayers=()=>names,BIG=[],vis=()=>true;
const saveQ={},sessions={},ui={week:'2030-01-06',range:'week'}, SCHED=Array.from({length:3},()=>[{id:'mb'}]);
${defs}
const day=d=>blank(ui.week,d,'mb');
const one={...day(0),absent:{'ג':'אחר','ד':'אחר'},completed:true,roster:names};
const two={...day(1),completed:false,present:{'א':true}};
sessions[one.id]=one;sessions[two.id]=two;
const report=repStats();
return {reported:report.tot.a,states:report.scheduled.map(h=>apprState(h.ses)),screen:report.scheduled.map(h=>tally(h.ses,h.slot)),approved:report.hist.filter(h=>apprState(h.ses)==='ok').map(h=>tally(h.ses,h.slot))};
`)(class extends Date{constructor(...args){super(...(args.length?args:[2030,0,9,12]))}});
assert.deepEqual(result.reported,{had:4,att:2});
assert.deepEqual(result.states,['ok','draft','none']);
assert.equal(result.approved[0].here,2);
console.log('Report fixture passed: 2 of 4 present, 1 of 3 sessions approved');
