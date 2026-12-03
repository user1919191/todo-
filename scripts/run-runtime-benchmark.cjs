const fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'..');process.chdir(root);
const duration=Number(process.argv[2]||65),trials=Number(process.argv[3]||2);
const seed=fs.existsSync('.audit/runtime-seed.json')?JSON.parse(fs.readFileSync('.audit/runtime-seed.json','utf8')).directory:path.join(root,'.audit/runtime-seed');
const baseline=fs.readFileSync('.audit/perf-before/.baseline-ref','utf8').trim();
const results=[];
for(let trial=1;trial<=trials;trial++){
 const order=trial%2?['before','after']:['after','before'];
 for(const version of order){
  const data=fs.mkdtempSync(path.join(root,'.audit/runtime-'+version+'-'));
  fs.copyFileSync(path.join(seed,'ticklike.db'),path.join(data,'ticklike.db'));
  const output=path.join(root,'.audit/runtime-'+version+'-'+trial+'.json');
  const env={...process.env,DOLIST_PERF_ROOT:version==='before'?path.join(root,'.audit/perf-before'):root,DOLIST_PERF_DATA:data,DOLIST_PERF_OUTPUT:output,DOLIST_PERF_SECONDS:String(duration)};
  delete env.ELECTRON_RUN_AS_NODE;delete env.ELECTRON_RENDERER_URL;
  console.log('RUN '+version+' trial '+trial+' '+new Date().toISOString());
  const run=spawnSync(require('electron'),['tests/runtime-performance-probe.cjs'],{env,windowsHide:true,encoding:'utf8',timeout:duration*2000+65000});
  fs.writeFileSync(path.join(root,'.audit/runtime-'+version+'-'+trial+'.log'),run.stdout+'\n'+run.stderr);
  if(run.status!==0)throw Error(run.stdout+'\n'+run.stderr+'\n'+run.error);
  console.log(run.stdout.trim());results.push({version,trial,...JSON.parse(fs.readFileSync(output,'utf8'))});
 }
}
fs.writeFileSync('.audit/runtime-comparison.json',JSON.stringify({baseline,tasks:3000,futureReminders:3000,durationSeconds:duration,trials,order:'AB then BA; sequential isolated processes; production builds; OS caches not cleared; main window hidden, renderer background throttling disabled equally',results},null,2));
