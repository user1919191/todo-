const fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process');
fs.mkdirSync('.audit',{recursive:true});
require('esbuild').buildSync({entryPoints:['tests/report-ui.ts'],outfile:'.audit/report-ui.cjs',define:{__dirname:JSON.stringify(path.resolve('dist/main'))},bundle:true,platform:'node',format:'cjs',external:['electron','sql.js'],logLevel:'warning'});
const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
const result=spawnSync(require('electron'),['.audit/report-ui.cjs'],{env,stdio:'inherit',windowsHide:true,timeout:100000});if(result.error)console.error(result.error);process.exit(result.status??1);
