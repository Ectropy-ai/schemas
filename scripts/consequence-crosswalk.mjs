// Applies migrations/consequence-3.0.0-to-4.0.0.json to one 3.0.0 consequence. It moves only what
// a 3.0.0 record states: a record with no cause, two different causes, an amount with no currency,
// or no measured effect is refused, never filled in.
import { load } from './lib.mjs';

const CROSSWALK = load('migrations/consequence-3.0.0-to-4.0.0.json');
const CAUSES = new Set(CROSSWALK.categories.filter((c) => c.to === 'cause').map((c) => c.from));
const KEPT = CROSSWALK.fields.filter((f) => f.disposition === 'kept').map((f) => f.from);
const HOURS_PER_DAY = 86400 / 3600; // units catalog: DAY and HUR in seconds

export function toV4(old) {
  const out = {};
  for (const k of KEPT) if (k in old) out[k] = old[k];
  out.schemaVersion = '4.0.0';

  const causes = [...new Set([old.category, ...(old.additionalCategories || [])].filter((c) => CAUSES.has(c)))];
  if (causes.length === 0) throw new Error(`${old.consequenceId}: no cause among its categories; state its cause to convert it`);
  if (causes.length > 1) throw new Error(`${old.consequenceId}: two causes (${causes.join(', ')}); one cause per consequence`);
  out.cause = causes[0];

  const effects = {};
  const b = old.budgetImpact || {};
  if (typeof b.amount === 'number') {
    if (!b.currency) throw new Error(`${old.consequenceId}: an amount with no currency; there is no default currency`);
    effects.cost = { direction: b.amount < 0 ? 'favourable' : 'adverse', amount: { amount: String(Math.abs(b.amount)), currency: b.currency } };
    if ('isConfirmed' in b) effects.cost.isConfirmed = b.isConfirmed;
    if ('costType' in b) effects.cost.costType = b.costType;
  }
  const s = old.scheduleImpact || {};
  if (Number.isInteger(s.delayDays)) {
    effects.time = { direction: s.delayDays < 0 ? 'favourable' : 'adverse', duration: `PT${Math.abs(s.delayDays) * HOURS_PER_DAY}H` };
    if ('affectedMilestones' in s) effects.time.affectedMilestones = s.affectedMilestones;
    if ('criticalPathImpact' in s) effects.time.criticalPathImpact = s.criticalPathImpact;
  }
  if (old.safetyImpact?.riskLevel) effects.safety = { riskLevel: old.safetyImpact.riskLevel };
  if (Object.keys(effects).length === 0) throw new Error(`${old.consequenceId}: no measured effect; state one to convert it`);
  out.effects = effects;
  return out;
}
