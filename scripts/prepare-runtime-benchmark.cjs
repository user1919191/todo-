const fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'..');process.chdir(root);
const baseline=process.argv[2]||'6c9b717';if(!/^[a-f0-9]{7,40}$/.test(baseline))throw Error('Expected baseline commit hash');
fs.mkdirSync('.audit',{recursive:true});
function run(cmd,args,options={}){const r=spawnSync(cmd,args,{stdio:'inherit',windowsHide:true,...options});if(r.status!==0)throw Error('Command failed: '+cmd+' '+args.join(' '));}
const baselineDir=path.join(root,'.audit/perf-before');
if(!fs.existsSync(path.join(baselineDir,'package.json'))){
 const archive=path.join(root,'.audit/baseline-source.zip');run('git',['archive','--format=zip','--output='+archive,baseline]);
 run('py',['-3','-c','import zipfile,sys; zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])',archive,baselineDir]);
 fs.symlinkSync(path.join(root,'node_modules'),path.join(baselineDir,'node_modules'),'junction');
 fs.writeFileSync(path.join(baselineDir,'.baseline-ref'),baseline);
}
const reference=path.join(baselineDir,'.baseline-ref');
if(!fs.existsSync(reference)||fs.readFileSync(reference,'utf8').trim()!==baseline)throw Error('Baseline directory does not match the requested commit; use a fresh .audit/perf-before directory');
run(process.execPath,[path.join(root,'node_modules/electron-vite/bin/electron-vite.js'),'build'],{cwd:baselineDir});
require('esbuild').buildSync({entryPoints:['tests/seed-runtime.ts'],outfile:'.audit/seed-runtime.cjs',bundle:true,platform:'node',external:['sql.js']});
run(process.execPath,['.audit/seed-runtime.cjs']);
