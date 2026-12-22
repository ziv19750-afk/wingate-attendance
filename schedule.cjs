const fs=require('node:fs');
const html=fs.readFileSync('index.html','utf8');
const defs=html.slice(html.indexOf('const MB='),html.indexOf('const DAYN='));
const s=Function(defs+';return SCHED')();
if(s.length!==6)throw Error('Unexpected timetable');
const json=JSON.stringify(s,null,2)+'\n',path='functions/schedule.json';
if(process.argv.includes('--write'))fs.writeFileSync(path,json);
else if(fs.readFileSync(path,'utf8')!==json)throw Error('Schedule mismatch. Refresh with node schedule.cjs --write');
