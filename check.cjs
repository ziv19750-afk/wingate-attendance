const {execFileSync}=require('node:child_process');
for(const step of ['schedule.cjs','attendance.test.cjs','sync.test.cjs','report.test.cjs','flows.test.cjs','updates.test.cjs','design.test.cjs','injury-audit.test.cjs']){
  execFileSync(process.execPath,[step==='schedule.cjs'?step:'tests/'+step,'index.html'],{stdio:'inherit'});
}
execFileSync(process.execPath,['tests/remind.test.mjs'],{stdio:'inherit'});
for(const script of ['scripts/remind.mjs','scripts/remind-core.mjs','functions/index.js','functions/digest.js','coach-sw.js'])execFileSync(process.execPath,['--check',script],{stdio:'inherit'});
console.log('Local checks passed. No network, external messages, production access or real push delivery.');
