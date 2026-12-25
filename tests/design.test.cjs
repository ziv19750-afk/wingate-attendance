'use strict';
const fs=require('node:fs');
const assert=require('node:assert/strict');
const test=require('node:test');
const vm=require('node:vm');
const html=fs.readFileSync(process.argv[2]||'index.html','utf8');
const script=html.match(/<script>([\s\S]*?)<\/script>/)[1];
const take=(a,b)=>script.slice(script.indexOf(a),script.indexOf(b,script.indexOf(a)+a.length));
const run=vm.createContext({ui:{},esc:x=>String(x).replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;')});
vm.runInContext(take('function rkCal(', 'const fmtPts=')+take('function rkTicks(', 'function renderRk('),run);
test('cancelled tile is not a close control; close selector scoped to dialog',()=>{
 assert.match(html,/\.sheet \.x\{[^}]*width:44px/);
 assert.doesNotMatch(html,/^\.x\{/m);
 assert.match(script,/class="tile\$\{ses\.cancelled\?' x':''\}"/)
});
test('file input constrained; common controls and calendar target 44px',()=>{
 assert.match(html,/#rs-file\{[^}]*width:100%;max-width:100%;min-height:var\(--tap\)/);
 assert.match(html,/--tap:44px/);
 assert.match(html,/\.tbtn\[data-calp\]\{min-height:var\(--tap\)!important\}/);
});
test('previous calendar month is exact and missing months are not mislabeled',()=>{
 assert.match(script,/pr=ms\.find\(r=>r\.id===rkCal\(cur\.id\)\[1\]\)\?\.players\?\.\[p\]/);
 assert.match(script,/const prev=ms\.find\(r=>r\.id===rkCal\(cur\.id\)\[1\]\)/);
 assert.equal(vm.runInContext("rkCal('2026-01')[1]",run),'2025-12');
});
test('chart scale distinct and bounded over tiny and ordinary values',()=>{
 for(const [a,b] of [[0,0],[0,100],[100,100],[10.001,10.004],[0.00000001,0.00000002],[90000,90000.00000005],[1,99999]]) {
  const ticks=Array.from(run.rkTicks(a,b));
  assert(ticks.length>=2&&ticks.length<=8);
  assert(ticks.every(Number.isFinite)&&ticks.every((v,i)=>!i||v>ticks[i-1]));
  assert(ticks[0]<=a+1e-10&&ticks.at(-1)>=b-1e-10);
 }
});
test('chart exposes labeled month selection and non-overlapping pointer zones',()=>{
 const pts=Array.from({length:12},(_,i)=>({m:'2026-'+String(12-i).padStart(2,'0'),v:100+i,r:i+1}));
 const out=run.rkChart(pts,'ניקוד ארצי','var(--cb)','n','דמה|שם');
 assert.match(out,/data-rk-choice="[^"]*\|n"/);
 assert.equal((out.match(/<option value="/g)||[]).length,13);
 const radii=[...out.matchAll(/r="([\d.]+)" fill="transparent"/g)].map(m=>+m[1]);assert.equal(radii.length,12);
 assert(radii.every(r=>r*2<262/11));
 assert.match(out,/aria-live="polite"/);
 assert.match(script,/t\.dataset\.rkChoice!==undefined/);
});
