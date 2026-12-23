'use strict';
// Local deterministic staging/verification only. No network, deploy, credentials or external data.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const root = path.resolve(__dirname, '..');
const out = path.join(root, 'hosting-public');
const names = [
  'index.html', 'manifest.json', 'manifest-v2.json', 'coach-sw.js',
  'icon-192.png', 'icon-512.png', 'icon-512-maskable.png', 'apple-touch-icon.png'
].sort();
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
function requireThat(ok, reason) { if (!ok) throw Error(reason); }
function readRegular(file) {
  const s = fs.lstatSync(file);
  requireThat(s.isFile() && !s.isSymbolicLink(), 'Not a regular source file: ' + file);
  return fs.readFileSync(file);
}
function verifyConfig() {
  const cfg = JSON.parse(readRegular(path.join(root, 'firebase.json')));
  const alias = JSON.parse(readRegular(path.join(root, '.firebaserc')));
  requireThat(cfg.hosting?.site === 'wingate-attendance' && cfg.hosting.public === 'hosting-public'
    && alias.projects?.default === 'wingate-attendance', 'Unexpected Hosting site, path or alias');
  const groups = cfg.hosting.headers;
  requireThat(JSON.stringify(groups.map(h=>h.source))===JSON.stringify(['**','/','/index.html','/coach-sw.js','/manifest-v2.json']), 'Unexpected Hosting header groups');
  const index = readRegular(path.join(root,'index.html')).toString('utf8');
  const scripts = [...index.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  requireThat(scripts.length===1, 'Exactly one inline script expected');
  const hash = 'sha256-' + crypto.createHash('sha256').update(scripts[0][1], 'utf8').digest('base64');
  const getCsp = group => group.headers.find(h=>h.key==='Content-Security-Policy')?.value;
  const cspRoot = getCsp(groups[1]), cspIndex = getCsp(groups[2]);
  requireThat(cspRoot===cspIndex && cspRoot?.includes("'" + hash + "'"), 'CSP inline hash mismatch; review Hosting config');
  requireThat(index.includes('authDomain:"wingate-attendance.web.app"'), 'Expected same-origin protected authentication domain');
  return hash;
}
function verify() {
  const dir = fs.lstatSync(out);
  requireThat(dir.isDirectory() && !dir.isSymbolicLink(), 'Invalid staging directory');
  const actual = fs.readdirSync(out).sort();
  requireThat(JSON.stringify(actual) === JSON.stringify(names), 'Staging contains missing/extra files; refuse deployment');
  for (const name of names) {
    requireThat(sha(readRegular(path.join(root,name)))===sha(readRegular(path.join(out,name))), 'Stale staged file: '+name);
  }
  const hash = verifyConfig();
  console.log('Verified 8 allowlisted staged public files; exact source bytes and CSP '+hash);
}
function build() {
  verifyConfig();
  requireThat(!fs.existsSync(out), 'Staging directory already exists. Review and move it aside manually, then rebuild. No automatic deletion.');
  const data=names.map(name=>[name,readRegular(path.join(root,name))]);
  fs.mkdirSync(out);
  for(const [name,bytes] of data) fs.writeFileSync(path.join(out,name),bytes,{flag:'wx'});
  verify();
}
try {
  const args = process.argv.slice(2);
  requireThat(args.length===0 || (args.length===1 && args[0]==='--verify'), 'Usage: node scripts/build-hosting.cjs [--verify]');
  if(args[0]==='--verify') verify(); else build();
} catch (err) { console.error(err.message); process.exitCode=1; }
