// Runs on GitHub Actions. Reads only the fields it needs, sends the reminders, prints counts only (the log is public).
import fs from 'node:fs';
import {plan,clock} from './remind-core.mjs';
const E=process.env,PROJECT='wingate-attendance',NUMBER='419997762019';
const FS=E.FS_BASE||'https://firestore.googleapis.com',FCM=E.FCM_BASE||'https://fcm.googleapis.com';
const SA=`attendance-reminder@${PROJECT}.iam.gserviceaccount.com`;
const AUD=`//iam.googleapis.com/projects/${NUMBER}/locations/global/workloadIdentityPools/github/providers/reminder`;
async function call(what,url,opt={}){
  const r=await fetch(url,{...opt,signal:AbortSignal.timeout(20000)});
  if(!r.ok){const e=Error(what+' failed with status '+r.status);e.status=r.status;throw e} // never the response text
  return r.json();
}
const post=(body,headers={})=>({method:'POST',headers:{'content-type':'application/json',...headers},body:JSON.stringify(body)});
// Keyless sign-in: a short GitHub identity is exchanged for a Google token that lasts up to an hour
async function signIn(){
  if(E.TEST_TOKEN)return E.TEST_TOKEN;
  const id=(await call('GitHub identity',E.ACTIONS_ID_TOKEN_REQUEST_URL+'&audience='+encodeURIComponent('https:'+AUD),{headers:{authorization:'bearer '+E.ACTIONS_ID_TOKEN_REQUEST_TOKEN}})).value;
  const scope='https://www.googleapis.com/auth/cloud-platform';
  const t=await call('Token exchange','https://sts.googleapis.com/v1/token',post({grantType:'urn:ietf:params:oauth:grant-type:token-exchange',audience:AUD,scope,requestedTokenType:'urn:ietf:params:oauth:token-type:access_token',subjectTokenType:'urn:ietf:params:oauth:token-type:jwt',subjectToken:id}));
  return (await call('Service account',`https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${SA}:generateAccessToken`,
    post({scope:['https://www.googleapis.com/auth/datastore','https://www.googleapis.com/auth/firebase.messaging'],lifetime:'600s'},{authorization:'Bearer '+t.access_token}))).accessToken;
}
const val=v=>!v?undefined:'stringValue'in v?v.stringValue:'booleanValue'in v?v.booleanValue:'arrayValue'in v?(v.arrayValue.values||[]).map(val):'mapValue'in v?Object.fromEntries(Object.entries(v.mapValue.fields||{}).map(([k,x])=>[k,val(x)])):undefined;
const row=d=>({id:decodeURIComponent(d.name.split('/').pop()),...Object.fromEntries(Object.entries(d.fields||{}).map(([k,v])=>[k,val(v)]))});
const token=await signIn(),auth={authorization:'Bearer '+token},docs=`${FS}/v1/projects/${PROJECT}/databases/(default)/documents`;
const query=async(col,fields,where)=>(await call('Read '+col,docs+':runQuery',post({structuredQuery:{from:[{collectionId:col}],select:{fields:fields.map(f=>({fieldPath:f}))},...(where?{where}:{})}},auth))).filter(x=>x.document).map(x=>row(x.document));
const now=E.TEST_NOW?new Date(E.TEST_NOW):new Date(),file='.reminders/sent.json';
let sent=new Set();try{sent=new Set(JSON.parse(fs.readFileSync(file,'utf8')))}catch{}
const access=(await query('access',['name','admin','slots'])).map(a=>({...a,email:a.id}));
let jobs;
if(E.MODE==='test')jobs=[{key:'',to:access.filter(a=>a.admin===true).map(a=>a.email),sid:'',title:'התראת ניסיון',body:'ההתראות מאפליקציית הנוכחות עובדות.'}];
else{
  const {week}=clock(now),schedule=JSON.parse(fs.readFileSync(new URL('../functions/schedule.json',import.meta.url),'utf8'));
  const ses=await query('sessions',['completed','cancelled','coach'],{fieldFilter:{field:{fieldPath:'week'},op:'EQUAL',value:{stringValue:week}}});
  const roster=(await query('config',['coaches'])).find(x=>x.id==='roster');
  jobs=plan(now,schedule,Object.fromEntries(ses.map(s=>[s.id,s])),roster?.coaches,access,sent);
}
const count={reminders:jobs.length,sent:0,noDevice:0,oldDevice:0,failed:0};
if(jobs.length){
  const device=new Map((await query('push',['tokens'])).map(p=>[p.id,p.tokens||[]])),bad=new Set(),keys=new Set();
  for(const j of jobs){
    keys.add(j.key);
    for(const email of new Set(j.to)){
      const list=device.get(email)||[];if(!list.length)count.noDevice++;
      for(const t of list)try{
        await call('Send',`${FCM}/v1/projects/${PROJECT}/messages:send`,post({message:{token:t,data:{kind:'attendance',title:j.title,body:j.body,sid:j.sid,tag:(j.key||'test')+(j.sid||'')},webpush:{headers:{TTL:'7200',Urgency:'high'}}}},auth));
        count.sent++;
      }catch(e){if(e.status===404||e.status===400)count.oldDevice++;else{count.failed++;bad.add(j.key)}}
    }
  }
  for(const k of keys)if(k&&!bad.has(k))sent.add(k); // a failed send is tried again on the next run
}
const {week}=clock(now),keep=[...sent].filter(k=>k.slice(0,10)>=week);
fs.mkdirSync('.reminders',{recursive:true});fs.writeFileSync(file,JSON.stringify(keep));
console.log(JSON.stringify(count));
if(count.failed)process.exitCode=1;
