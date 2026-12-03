const fs=require('node:fs');
const {spawnSync}=require('node:child_process');
const path=require('node:path');
fs.mkdirSync('.audit',{recursive:true});
require('esbuild').buildSync({entryPoints:['tests/reminder-ui.ts'],outfile:'.audit/reminder-test.cjs',define:{__dirname:JSON.stringify(path.resolve('dist/main'))},bundle:true,platform:'node',format:'cjs',external:['electron','sql.js'],logLevel:'warning'});
const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
const result=spawnSync(require('electron'),['.audit/reminder-test.cjs'],{env,stdio:'inherit',windowsHide:true,timeout:55000});
if(result.error)console.error(result.error);
process.exit(result.status??1);
