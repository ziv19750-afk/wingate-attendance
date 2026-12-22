'use strict';
// Exercise the original click handlers and rendered HTML with a minimal DOM adapter.
// The app boot is replaced, so there are no external services or persisted fixtures.
const {test}=require('node:test'), assert=require('node:assert/strict'),fs=require('node:fs');
const html=fs.readFileSync(process.argv[2]||'index.html','utf8');
const script=html.split('<script>')[1].split('</script>')[0];
for(const admin of [false,true])test((admin?'manager':'coach')+' can correct an old approved session twice and approve again',async()=>{
  const nodes=new Map(),listeners={};
  const element=id=>{
    if(!nodes.has(id))nodes.set(id,{id,hidden:false,classList:{add(){},toggle(){},remove(){},contains(){return false}},
      addEventListener(type,fn){(listeners[id+'-'+type]??=[]).push(fn)},querySelector:element,querySelectorAll:()=>[],focus(){},setAttribute(){},contains(){return false}});
    return nodes.get(id);
  };
  const doc={getElementById:element,querySelector:element,body:element('body'),querySelectorAll:()=>[],addEventListener(){}};
  const mock=`
    me={name:'Test',admin,slots:['mb']};authState='in';accessState='ok';applyRole();setRoster({big:['א','ב']});rosterReady=evReady=true;
    const sample='2026-12-20_0_mb';
    sessions[sample]={...blank('2026-12-20',0,'mb'),roster:['א','ב'],completed:true,coach:'Test',present:{'א':true,'ב':true}};
    render();
    return {state:()=>structuredClone(sessions[sample]),showUpdates,sample};
  `;
  const api=Function('admin','document','location','matchMedia','setTimeout','requestAnimationFrame','scrollTo','firebase','window',
    'const addEventListener=()=>{};'+script.replace("const coachPushKey='';","const coachPushKey='stub';").replace('\nboot();\n','\n'+mock+'\n'))(
      admin,doc,{search:''},()=>({matches:true}),()=>0,()=>{},()=>{},
      {functions:()=>({httpsCallable:()=>async()=>({data:{admin,brief:[],weekly:['דוגמה'],coaches:[],messages:[],pending:[{key:'2026-12-20_0_mb',text:'טסט'}]}})})},{addEventListener(){}});
  assert.equal(element('wnav').innerHTML.includes('data-nav="reports"'),admin);
  await api.showUpdates();
  assert.equal(element('sheet-b').innerHTML.includes('id="noticeForm"'),admin);
  assert.ok(element('sheet-b').innerHTML.includes('data-retro'));
  const key=api.sample;
  await element('notices').onclick({target:{closest:()=>({dataset:{retro:key}})}});
  assert.ok(element('view').innerHTML.includes('data-quick'));
  const click=dataset=>{for(const fn of listeners['view-click'])fn({target:{closest:()=>({dataset})}})};
  click({quick:'no',person:'א',k:key});
  assert.equal(api.state().completed,false);assert.ok(api.state().absent['א']);assert.ok(!api.state().present?.['א']);
  click({approve:key});assert.equal(api.state().completed,true);
  click({quick:'yes',person:'א',k:key});assert.equal(api.state().completed,false);
  click({approve:key});assert.equal(api.state().completed,true);
  assert.ok(api.state().present['א']);assert.ok(!api.state().absent['א']);
  if(admin){
    listeners['wnav-click'][0]({target:{closest:()=>({dataset:{nav:'reports'}})}});
    assert.ok(element('view').innerHTML.includes('sumhead'));
  }
});
