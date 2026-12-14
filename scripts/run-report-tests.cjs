const fs=require('node:fs'),path=require('node:path'),Module=require('node:module');
const {EventEmitter}=require('node:events');
const root=path.resolve('.audit');fs.mkdirSync(root,{recursive:true});
global.__AGENT_DATA__=fs.mkdtempSync(path.join(root,'report-data-'));
const original=Module._load;
Module._load=function(name,parent,main){
 if(name==='electron')return {net:{fetch:(...args)=>globalThis.fetch(...args)},app:{getPath:()=>global.__AGENT_DATA__},powerMonitor:new EventEmitter(),safeStorage:{isEncryptionAvailable:()=>true,getSelectedStorageBackend:()=> 'unknown',encryptString:s=>Buffer.from('test-only:'+s),decryptString:b=>b.toString().slice(10)}};
 return original.call(this,name,parent,main);
};
require('esbuild').buildSync({entryPoints:['tests/reports.test.ts'],outfile:'.audit/report-tests.cjs',bundle:true,platform:'node',format:'cjs',external:['electron','sql.js'],logLevel:'warning'});
require('../.audit/report-tests.cjs');
