// Runs each suite sequentially, preserves its log, and fails on the first nonzero exit.
const fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'..');process.chdir(root);fs.mkdirSync('.audit',{recursive:true});
const steps=[
 ['build','node_modules/electron-vite/bin/electron-vite.js',['build'],60000],
 ['typecheck','node_modules/typescript/bin/tsc',['--noEmit'],60000],
 ['core','scripts/run-tests.cjs',[],60000],
 ['timezones','scripts/run-timezone-tests.cjs',[],30000],
 ['crash','scripts/run-crash-tests.cjs',[],60000],
 ['reminders','scripts/run-reminder-tests.cjs',[],60000],
 ['ui','scripts/run-ui-tests.cjs',[],270000],
 ['system','scripts/run-system-tests.cjs',[],45000],
 ['installer','scripts/run-installer-tests.cjs',[],600000],
 ['zip','node_modules/electron-builder/cli.js',['--win','zip','--x64','--publish','never'],600000],
 ['portable','scripts/run-portable-tests.cjs',[],180000],
];
const commands=[];let coreOutput='';
for(const [name,script,args,timeout] of steps){
 console.log('START '+name);const started=Date.now();
 const run=spawnSync(process.execPath,[script,...args],{cwd:root,encoding:'utf8',windowsHide:true,timeout,maxBuffer:16*1024*1024});
 const output=(run.stdout||'')+'\n'+(run.stderr||'');fs.writeFileSync('.audit/full-audit-'+name+'.log',output);
 commands.push({name,startedAt:new Date(started).toISOString(),elapsedMs:Date.now()-started,exitCode:run.status,error:run.error?.message});
 fs.writeFileSync('.audit/full-audit-commands.json',JSON.stringify(commands,null,2));
 if(name==='core')coreOutput=output;
 if(run.status!==0){console.error(output,run.error);process.exit(1);}
 console.log('PASS '+name+' '+(Date.now()-started)+' ms');
}
const read=name=>JSON.parse(fs.readFileSync('.audit/'+name,'utf8'));
const portableResults=`portable-${require('../package.json').version.replaceAll('.','-')}-results.json`;
const ui=read('ui-results.json');
const report={verifiedAt:new Date().toISOString(),commands,build:true,typecheck:true,core:{passed:Number(/ℹ pass (\d+)/.exec(coreOutput)?.[1]),failed:Number(/ℹ fail (\d+)/.exec(coreOutput)?.[1])},ui:{passed:ui.filter(x=>x.passed).length,failed:ui.filter(x=>x.passed===false).length,consoleErrors:ui.filter(x=>x.type==='console').length,cases:ui},reminderSpecial:{passed:true},timezones:read('timezone-results.json'),crash:read('crash-results.json'),system:read('system-results.json'),installer:read('installer-results.json'),portable:read(portableResults)};
fs.writeFileSync('.audit/full-test-results.json',JSON.stringify(report,null,2));console.log('Full audit passed. See .audit/full-test-results.json');
