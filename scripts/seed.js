import { pool, query, transaction } from '../src/db.js';
import { config } from '../src/config.js';
import { hashPassword } from '../src/security.js';
const hash=await hashPassword(config.adminPassword);
await transaction(async client=>{
  const tenant=(await client.query(`INSERT INTO tenants(name,slug,plan,branding,settings) VALUES('CWD Engineering LTD','cwd-engineering','business',$1,$2) ON CONFLICT(slug) DO UPDATE SET name=excluded.name RETURNING id`,[{primary:'#14324a',logo:'/cwd-logo.png'},{timezone:'Europe/London',currency:'GBP'}])).rows[0];
  const admin=(await client.query(`INSERT INTO users(email,password_hash,name,role,tenant_id) VALUES($1,$2,'CWD Administrator','admin',$3) ON CONFLICT(email) DO UPDATE SET tenant_id=excluded.tenant_id RETURNING id`,[config.adminEmail,hash,tenant.id])).rows[0];
  await client.query(`INSERT INTO memberships(tenant_id,user_id,role,permissions) VALUES($1,$2,'admin',$3) ON CONFLICT DO NOTHING`,[tenant.id,admin.id,['*']]);
  const company=(await client.query(`INSERT INTO organisations(type,name,contact_name,email,telephone,address,tenant_id) VALUES('company','CWD Engineering LTD','Carl Davies','sales@cwdengineering.co.uk','01362 820504','Mile Road, Reymerston, NR9 4QZ',$1) RETURNING id`,[tenant.id])).rows[0];
  const customer=(await client.query(`INSERT INTO organisations(type,name,contact_name,address,tenant_id) VALUES('customer','Muntons PLC','Kevin Stagles','Stowmarket',$1) RETURNING id`,[tenant.id])).rows[0];
  await client.query(`INSERT INTO organisations(type,name,tenant_id) VALUES('supplier','BOC Gas',$1)`,[tenant.id]);
  await client.query(`UPDATE users SET organisation_id=$1 WHERE id=$2`,[company.id,admin.id]);
  await client.query(`INSERT INTO projects(project_number,title,customer_id,manager_id,stage,location,quoted_value,budget_labour_hours,budget_material,tenant_id) VALUES('CWD 2746','Cooling Tower Steel Work',$1,$2,'quotation','Muntons PLC, Stowmarket',29841.60,90,5000,$3) ON CONFLICT(project_number) DO UPDATE SET tenant_id=excluded.tenant_id`,[customer.id,admin.id,tenant.id]);
  await client.query(`INSERT INTO workflow_rules(tenant_id,name,trigger_event,conditions,actions) VALUES
  ($1,'Accepted quotation creates delivery workflow','quotation.accepted','{}',$2),
  ($1,'Failed inspection creates NCR','inspection.failed','{}',$3)`,[tenant.id,[{type:'create_project'},{type:'create_work_order'},{type:'notify',role:'manager',message:'RAMS preparation required'}],[{type:'create_record',module:'ncr'},{type:'notify',role:'manager'}]]);
  for(const provider of ['microsoft365','xero','sage','powerbi','sharepoint','onedrive','teams']) await client.query(`INSERT INTO integration_connections(tenant_id,provider,status) VALUES($1,$2,'disconnected') ON CONFLICT DO NOTHING`,[tenant.id,provider]);
});
console.log('CWD OS v1 seed complete. Change the initial administrator password immediately.');await pool.end();
