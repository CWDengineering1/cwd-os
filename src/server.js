import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import multer from 'multer';
import { z } from 'zod';
import { config } from './config.js';
import { query, transaction } from './db.js';
import { authenticate, allow, issueSession, revokeSession, verifyPassword } from './security.js';
import { modules, nextReference, projectMargin, canStartProject } from './domain.js';
import { supportedIntegrations, buildCopilotAnswer, applyWorkflow, resolveSyncConflict } from './platform.js';

fs.mkdirSync(config.uploadDir, { recursive: true });
const upload = multer({ dest: config.uploadDir, limits: { fileSize: config.maxUploadMb * 1024 * 1024 } });
const app = express();
app.set('trust proxy', config.trustProxy);
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: false }));
app.use(cookieParser());
app.use('/api/auth/login', rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: true, legacyHeaders: false }));
app.use(express.static(new URL('../public', import.meta.url).pathname));

async function audit(req, action, entityType, entityId, metadata = {}) {
  await query('INSERT INTO audit_log(user_id,action,entity_type,entity_id,metadata,ip_address) VALUES($1,$2,$3,$4,$5,$6)', [req.user?.sub || null, action, entityType, entityId || null, metadata, req.ip]);
}

app.get('/api/health', async (_req, res) => {
  try { await query('SELECT 1'); res.json({ status: 'ok', service: 'cwd-os-cloud', time: new Date().toISOString() }); }
  catch { res.status(503).json({ status: 'degraded' }); }
});

app.post('/api/auth/login', async (req, res) => {
  const parsed = z.object({ email: z.string().email(), password: z.string().min(8) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: 'Valid email and password required' });
  const result = await query('SELECT * FROM users WHERE lower(email)=lower($1) AND active=true', [parsed.data.email]);
  const user = result.rows[0];
  if (!user || (user.locked_until && new Date(user.locked_until) > new Date()) || !(await verifyPassword(parsed.data.password, user.password_hash))) {
    if (user) await query("UPDATE users SET failed_logins=failed_logins+1, locked_until=CASE WHEN failed_logins+1 >= 5 THEN now()+interval '15 minutes' ELSE locked_until END WHERE id=$1", [user.id]);
    return res.status(401).json({ error: 'Invalid credentials' });
  }
  await query('UPDATE users SET failed_logins=0, locked_until=NULL, updated_at=now() WHERE id=$1', [user.id]);
  const token = await issueSession(user);
  res.cookie('cwd_session', token, { httpOnly: true, secure: config.cookieSecure, sameSite: 'lax', maxAge: 8 * 60 * 60 * 1000 });
  res.json({ user: { id: user.id, name: user.name, email: user.email, role: user.role } });
});

app.post('/api/auth/logout', authenticate, async (req, res) => { await revokeSession(req.token); res.clearCookie('cwd_session'); res.status(204).end(); });
app.get('/api/auth/me', authenticate, async (req, res) => { const r = await query('SELECT id,name,email,role FROM users WHERE id=$1', [req.user.sub]); res.json(r.rows[0]); });

app.get('/api/dashboard', authenticate, async (_req, res) => {
  const [projects, records, notifications] = await Promise.all([
    query('SELECT * FROM projects ORDER BY updated_at DESC LIMIT 20'),
    query("SELECT module,status,count(*)::int AS count FROM records GROUP BY module,status ORDER BY module,status"),
    query('SELECT * FROM notifications WHERE read_at IS NULL ORDER BY created_at DESC LIMIT 20')
  ]);
  res.json({ projects: projects.rows.map(p => ({ ...p, ...projectMargin(p) })), recordCounts: records.rows, notifications: notifications.rows });
});

app.get('/api/projects', authenticate, async (_req, res) => { const r = await query('SELECT p.*,o.name customer_name,u.name manager_name FROM projects p LEFT JOIN organisations o ON o.id=p.customer_id LEFT JOIN users u ON u.id=p.manager_id ORDER BY p.project_number'); res.json(r.rows); });
app.post('/api/projects', authenticate, allow('admin','director','manager'), async (req, res) => {
  const parsed = z.object({ project_number:z.string().min(2), title:z.string().min(2), customer_id:z.string().uuid().nullable().optional(), location:z.string().optional(), quoted_value:z.coerce.number().nonnegative().default(0) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const r = await query('INSERT INTO projects(project_number,title,customer_id,manager_id,location,quoted_value) VALUES($1,$2,$3,$4,$5,$6) RETURNING *', [parsed.data.project_number, parsed.data.title, parsed.data.customer_id || null, req.user.sub, parsed.data.location || null, parsed.data.quoted_value]);
  await audit(req,'create','project',r.rows[0].id,{ project_number: parsed.data.project_number }); res.status(201).json(r.rows[0]);
});

app.get('/api/organisations', authenticate, async (req, res) => { const values=[]; let sql='SELECT * FROM organisations'; if(req.query.type){values.push(req.query.type);sql+=' WHERE type=$1';} sql+=' ORDER BY name'; const r=await query(sql,values);res.json(r.rows); });

app.get('/api/records/:module', authenticate, async (req, res) => {
  if (!modules.includes(req.params.module)) return res.status(404).json({ error:'Unknown module' });
  const r = await query('SELECT r.*,p.project_number,p.title project_title,u.name owner_name FROM records r LEFT JOIN projects p ON p.id=r.project_id LEFT JOIN users u ON u.id=r.owner_id WHERE r.module=$1 ORDER BY r.created_at DESC', [req.params.module]); res.json(r.rows);
});
app.post('/api/records/:module', authenticate, allow('admin','director','manager','employee'), async (req, res) => {
  const module = req.params.module; if (!modules.includes(module)) return res.status(404).json({ error:'Unknown module' });
  const parsed = z.object({ title:z.string().min(2), status:z.string().default('draft'), project_id:z.string().uuid().nullable().optional(), due_at:z.string().datetime().nullable().optional(), data:z.record(z.any()).default({}) }).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });
  const created = await transaction(async client => {
    const seq = await client.query('SELECT count(*)::int+1 seq FROM records WHERE module=$1 AND extract(year from created_at)=extract(year from now())', [module]);
    const reference = nextReference(module, new Date().getFullYear(), seq.rows[0].seq);
    const r = await client.query('INSERT INTO records(module,reference,title,status,project_id,owner_id,due_at,data,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$6) RETURNING *', [module,reference,parsed.data.title,parsed.data.status,parsed.data.project_id||null,req.user.sub,parsed.data.due_at||null,parsed.data.data]);
    return r.rows[0];
  });
  await audit(req,'create',module,created.id,{ reference: created.reference }); res.status(201).json(created);
});
app.patch('/api/records/:module/:id', authenticate, allow('admin','director','manager'), async (req,res)=>{
  const parsed=z.object({status:z.string().optional(),title:z.string().min(2).optional(),data:z.record(z.any()).optional()}).safeParse(req.body);if(!parsed.success)return res.status(400).json({error:parsed.error.flatten()});
  const r=await query('UPDATE records SET status=COALESCE($1,status),title=COALESCE($2,title),data=COALESCE($3,data),updated_at=now() WHERE id=$4 AND module=$5 RETURNING *',[parsed.data.status||null,parsed.data.title||null,parsed.data.data||null,req.params.id,req.params.module]);
  if(!r.rowCount)return res.status(404).json({error:'Record not found'});await audit(req,'update',req.params.module,req.params.id,parsed.data);res.json(r.rows[0]);
});

app.post('/api/documents', authenticate, upload.single('file'), async (req,res)=>{
  if(!req.file)return res.status(400).json({error:'File required'});
  const r=await query('INSERT INTO documents(record_id,project_id,document_number,title,revision,status,filename,storage_key,mime_type,size_bytes,uploaded_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *',[req.body.record_id||null,req.body.project_id||null,req.body.document_number||`DOC-${Date.now()}`,req.body.title||req.file.originalname,req.body.revision||'1','draft',req.file.originalname,req.file.filename,req.file.mimetype,req.file.size,req.user.sub]);
  await audit(req,'upload','document',r.rows[0].id,{filename:req.file.originalname});res.status(201).json(r.rows[0]);
});
app.get('/api/documents', authenticate, async (_req,res)=>{const r=await query('SELECT * FROM documents ORDER BY created_at DESC');res.json(r.rows);});

app.post('/api/workflows/start-project/:id', authenticate, allow('admin','director','manager'), async (req,res)=>{
  const [rams, permits] = await Promise.all([
    query("SELECT count(*)::int c FROM records WHERE project_id=$1 AND module='rams' AND status='approved'",[req.params.id]),
    query("SELECT count(*)::int c FROM records WHERE project_id=$1 AND module='permits' AND due_at < now() AND status NOT IN ('closed','cancelled')",[req.params.id])
  ]);
  const gate={approvedRams:rams.rows[0].c,expiredPermits:permits.rows[0].c};
  if(!canStartProject(gate))return res.status(409).json({error:'Operational gate failed',gate});
  const r=await query("UPDATE projects SET stage='in_progress',updated_at=now() WHERE id=$1 RETURNING *",[req.params.id]);await audit(req,'start','project',req.params.id,gate);res.json(r.rows[0]);
});

app.get('/api/audit', authenticate, allow('admin','director'), async (_req,res)=>{const r=await query('SELECT a.*,u.name user_name FROM audit_log a LEFT JOIN users u ON u.id=a.user_id ORDER BY a.created_at DESC LIMIT 500');res.json(r.rows);});

app.get('/api/platform/summary', authenticate, async (req,res)=>{
  const [tenants, workflows, integrations] = await Promise.all([
    query('SELECT id,name,slug,plan,branding,settings FROM tenants WHERE active=true ORDER BY name'),
    query('SELECT id,name,trigger_event,enabled FROM workflow_rules WHERE tenant_id IS NULL OR tenant_id=$1 ORDER BY name',[req.user.tenant_id||null]),
    query('SELECT provider,status,last_sync_at FROM integration_connections WHERE tenant_id=$1 ORDER BY provider',[req.user.tenant_id||null])
  ]);
  res.json({tenants:tenants.rows,workflows:workflows.rows,integrations:integrations.rows,supportedIntegrations,capabilities:['multi-tenant','PWA offline shell','workflow automation','API/webhooks','customer portal','supplier portal','copilot']});
});

app.post('/api/copilot/ask', authenticate, async (req,res)=>{
  const parsed=z.object({question:z.string().min(2)}).safeParse(req.body); if(!parsed.success)return res.status(400).json({error:'Question required'});
  const [overdue,ncrs,permits,portfolio]=await Promise.all([
    query("SELECT count(*)::int c FROM records WHERE due_at<now() AND status NOT IN ('closed','completed','cancelled')"),
    query("SELECT count(*)::int c FROM records WHERE module='ncr' AND status NOT IN ('closed','completed')"),
    query("SELECT count(*)::int c FROM records WHERE module='permits' AND due_at BETWEEN now() AND now()+interval '30 days'"),
    query('SELECT COALESCE(sum(quoted_value),0) revenue,COALESCE(sum(actual_labour+actual_material),0) costs FROM projects')
  ]);
  const revenue=Number(portfolio.rows[0].revenue),costs=Number(portfolio.rows[0].costs);
  const answer=buildCopilotAnswer(parsed.data.question,{overdueActions:overdue.rows[0].c,openNcrs:ncrs.rows[0].c,expiringPermits:permits.rows[0].c,marginPercent:revenue?((revenue-costs)/revenue*100):0});
  await audit(req,'ask','copilot',null,{question:parsed.data.question}); res.json({answer,generatedAt:new Date().toISOString(),mode:'grounded-rule-engine'});
});

app.get('/api/workflows', authenticate, allow('admin','director','manager'), async (req,res)=>{const r=await query('SELECT * FROM workflow_rules WHERE tenant_id=$1 ORDER BY created_at DESC',[req.user.tenant_id||null]);res.json(r.rows);});
app.post('/api/workflows', authenticate, allow('admin','director'), async (req,res)=>{
  const parsed=z.object({name:z.string().min(2),trigger_event:z.string().min(2),conditions:z.record(z.any()).default({}),actions:z.array(z.record(z.any())).min(1),enabled:z.boolean().default(true)}).safeParse(req.body);if(!parsed.success)return res.status(400).json({error:parsed.error.flatten()});
  const r=await query('INSERT INTO workflow_rules(tenant_id,name,trigger_event,conditions,actions,enabled) VALUES($1,$2,$3,$4,$5,$6) RETURNING *',[req.user.tenant_id,parsed.data.name,parsed.data.trigger_event,parsed.data.conditions,parsed.data.actions,parsed.data.enabled]);await audit(req,'create','workflow_rule',r.rows[0].id);res.status(201).json(r.rows[0]);
});
app.post('/api/workflows/execute', authenticate, allow('admin','director','manager'), async (req,res)=>{
  const parsed=z.object({type:z.string(),entity_type:z.string().optional(),entity_id:z.string().optional(),payload:z.record(z.any()).default({})}).safeParse(req.body);if(!parsed.success)return res.status(400).json({error:parsed.error.flatten()});
  const rules=await query('SELECT * FROM workflow_rules WHERE tenant_id=$1 AND enabled=true AND trigger_event=$2',[req.user.tenant_id,parsed.data.type]);
  const actions=rules.rows.flatMap(rule=>applyWorkflow(rule,{type:parsed.data.type,payload:parsed.data.payload}));
  const run=await query('INSERT INTO workflow_runs(tenant_id,trigger_event,entity_type,entity_id,result) VALUES($1,$2,$3,$4,$5) RETURNING *',[req.user.tenant_id,parsed.data.type,parsed.data.entity_type||null,parsed.data.entity_id||null,{actions}]);res.json(run.rows[0]);
});

app.get('/api/integrations', authenticate, allow('admin','director'), async (req,res)=>{const r=await query('SELECT id,provider,status,configuration,last_sync_at FROM integration_connections WHERE tenant_id=$1 ORDER BY provider',[req.user.tenant_id]);res.json({supported:supportedIntegrations,connections:r.rows});});
app.post('/api/integrations/:provider/connect', authenticate, allow('admin','director'), async (req,res)=>{
  if(!supportedIntegrations.includes(req.params.provider))return res.status(400).json({error:'Unsupported provider'});
  const r=await query("INSERT INTO integration_connections(tenant_id,provider,status,configuration) VALUES($1,$2,'configured',$3) ON CONFLICT(tenant_id,provider) DO UPDATE SET status='configured',configuration=excluded.configuration RETURNING id,provider,status,configuration",[req.user.tenant_id,req.params.provider,req.body||{}]);await audit(req,'configure','integration',r.rows[0].id,{provider:req.params.provider});res.json(r.rows[0]);
});

app.post('/api/mobile/sync', authenticate, async (req,res)=>{
 const parsed=z.object({device_id:z.string().min(2),changes:z.array(z.object({entity_type:z.string(),operation:z.string(),payload:z.record(z.any()),client_timestamp:z.string().datetime().optional()})).max(250)}).safeParse(req.body);if(!parsed.success)return res.status(400).json({error:parsed.error.flatten()});
 const results=[];for(const change of parsed.data.changes){const decision=resolveSyncConflict(new Date().toISOString(),change.client_timestamp);const r=await query('INSERT INTO sync_queue(tenant_id,device_id,entity_type,operation,payload,client_timestamp,processed_at,result) VALUES($1,$2,$3,$4,$5,$6,now(),$7) RETURNING id',[req.user.tenant_id,parsed.data.device_id,change.entity_type,change.operation,change.payload,change.client_timestamp||null,{decision}]);results.push({id:r.rows[0].id,decision});}res.json({processed:results.length,results});
});

app.use('/api', (_req,res)=>res.status(404).json({error:'Endpoint not found'}));
app.get('*', (_req,res)=>res.sendFile(path.join(new URL('../public', import.meta.url).pathname,'index.html')));
app.use((error,_req,res,_next)=>{console.error(error);res.status(500).json({error:'Unexpected server error'});});

app.listen(config.port,()=>console.log(`CWD OS Cloud listening on ${config.port}`));
