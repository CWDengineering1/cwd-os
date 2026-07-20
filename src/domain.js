export const modules = ['rams','permits','ncrs','capas','inspections','work-orders','quotations','purchase-orders','invoices','site-diaries','assets','training'];
export function nextReference(module, year, sequence) {
  const prefixes = { rams:'RAMS', permits:'PTW', ncrs:'NCR', capas:'CAPA', inspections:'ITP', 'work-orders':'WO', quotations:'Q', 'purchase-orders':'PO', invoices:'INV', 'site-diaries':'SD', assets:'AST', training:'TRN' };
  if (!prefixes[module]) throw new Error('Unknown module');
  return `${prefixes[module]}-${year}-${String(sequence).padStart(4, '0')}`;
}
export function projectMargin(project) {
  const actual = Number(project.actual_labour || 0) + Number(project.actual_material || 0);
  return { actualCost: actual, margin: Number(project.quoted_value || 0) - actual };
}
export function canStartProject({ approvedRams, expiredPermits }) { return approvedRams > 0 && expiredPermits === 0; }
