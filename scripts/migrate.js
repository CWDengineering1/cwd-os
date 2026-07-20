import fs from 'node:fs/promises';
import { pool } from '../src/db.js';
const dir=new URL('../db/',import.meta.url);
const files=(await fs.readdir(dir)).filter(f=>f.endsWith('.sql')).sort();
for(const file of files){await pool.query(await fs.readFile(new URL(file,dir),'utf8'));console.log(`Applied ${file}`);}
await pool.end();
