import crypto from 'node:crypto';

export const supportedIntegrations = ['microsoft365','xero','sage','powerbi','sharepoint','onedrive','teams'];

export function weightedPipeline(opportunities = []) {
  return opportunities.reduce((sum, item) => sum + Number(item.value || 0) * Number(item.probability || 0) / 100, 0);
}

export function buildCopilotAnswer(question, context = {}) {
  const q = String(question || '').toLowerCase();
  if (q.includes('overdue')) return `${context.overdueActions || 0} overdue actions require attention.`;
  if (q.includes('permit')) return `${context.expiringPermits || 0} permits expire within the next 30 days.`;
  if (q.includes('margin')) return `Current portfolio gross margin is ${Number(context.marginPercent || 0).toFixed(1)}%.`;
  if (q.includes('ncr')) return `${context.openNcrs || 0} NCRs are currently open.`;
  return 'I can report on overdue actions, permits, margins, NCRs, projects, labour and compliance records.';
}

export function webhookSignature(secret, body) {
  return crypto.createHmac('sha256', secret).update(body).digest('hex');
}

export function applyWorkflow(rule, event) {
  if (!rule?.enabled || rule.trigger_event !== event.type) return [];
  const conditions = rule.conditions || {};
  for (const [key, expected] of Object.entries(conditions)) {
    if (event.payload?.[key] !== expected) return [];
  }
  return Array.isArray(rule.actions) ? rule.actions : [];
}

export function resolveSyncConflict(serverUpdatedAt, clientTimestamp) {
  if (!clientTimestamp) return 'server';
  return new Date(clientTimestamp) > new Date(serverUpdatedAt) ? 'client' : 'server';
}
