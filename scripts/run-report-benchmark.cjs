const fs=require('node:fs'),path=require('node:path'),Module=require('node:module');
const root=path.resolve('.audit');fs.mkdirSync(root,{recursive:true});global.__AGENT_DATA__=fs.mkdtempSync(path.join(root,'report-benchmark-'));
const original=Module._load;Module._load=function(name,parent,main){if(name==='electron')return{app:{getPath:()=>global.__AGENT_DATA__},safeStorage:{}};return original.call(this,name,parent,main);};
require('esbuild').buildSync({entryPoints:['tests/report-benchmark.ts'],outfile:'.audit/report-benchmark.cjs',bundle:true,platform:'node',format:'cjs',external:['electron','sql.js'],logLevel:'warning'});require('../.audit/report-benchmark.cjs');
