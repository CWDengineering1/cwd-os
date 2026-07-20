import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { config } from '../src/config.js';
fs.mkdirSync(config.backupDir,{recursive:true});
const filename=`cwd-os-${new Date().toISOString().replaceAll(':','-')}.sql`;
const result=spawnSync('pg_dump',[config.databaseUrl,'--file',`${config.backupDir}/${filename}`],{stdio:'inherit'});
if(result.status!==0)process.exit(result.status||1);console.log(filename);
