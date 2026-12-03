const fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'..');process.chdir(root);const results=[];
const seed=fs.existsSync('.audit/runtime-seed.json')?JSON.parse(fs.readFileSync('.audit/runtime-seed.json','utf8')).directory:path.join(root,'.audit/runtime-seed');
const baseline=fs.readFileSync('.audit/perf-before/.baseline-ref','utf8').trim();
for(let trial=1;trial<=3;trial++)for(const version of trial%2?['before','after']:['after','before']){
 const data=fs.mkdtempSync(path.join(root,'.audit/paired-startup-'));
 fs.copyFileSync(path.join(seed,'ticklike.db'),path.join(data,'ticklike.db'));
 const env={...process.env,DOLIST_PROBE_DATA:data,DOLIST_PROBE_START:String(Date.now()),DOLIST_PROBE_ROOT:version==='before'?path.join(root,'.audit/perf-before'):root};delete env.ELECTRON_RUN_AS_NODE;delete env.ELECTRON_RENDERER_URL;
 const run=spawnSync(require('electron'),['tests/startup-probe.cjs'],{env,encoding:'utf8',windowsHide:true,timeout:50000});
 if(run.status!==0)throw Error(run.stdout+'\n'+run.stderr);
 const line=run.stdout.split('\n').find(l=>l.startsWith('PROBE_RESULT '));if(!line)throw Error(run.stdout);
 const result={version,trial,...JSON.parse(line.slice(13))};results.push(result);console.log(JSON.stringify(result));
}
fs.writeFileSync('.audit/startup-comparison.json',JSON.stringify({baseline,tasks:3000,futureReminders:3000,results},null,2));
