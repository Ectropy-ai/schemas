// Applies migrations/consequence-3.0.0-to-4.0.0.json to one 3.0.0 consequence. It moves only what
// a 3.0.0 record states: a record with no cause, two different causes, an amount with no currency,
// or no measured effect is refused, never filled in.
import { load } from './lib.mjs';

const CROSSWALK = load('migrations/consequence-3.0.0-to-4.0.0.json');
const CAUSES = new Set(CROSSWALK.categories.filter((c) => c.to === 'cause').map((c) => c.from));
const KEPT = CROSSWALK.fields.filter((f) => f.disposition === 'kept').map((f) => f.from);
const HOURS_PER_DAY = 86400 / 3600; // units catalog: DAY and HUR in seconds

export function toV4(old) {
  const causes = [...new Set([old.category, ...(old.additionalCategories || [])].filter((c) => CAUSES.has(c)))];
  if (causes.length === 0) throw new Error(`${old.consequenceId}: no cause among its categories; state its cause to convert it`);
  if (causes.length > 1) throw new Error(`${old.consequenceId}: two causes (${causes.join(', ')}); one cause per consequence`);
  return withCause(old, causes[0], '4.0.0');
}

// 4.1.0: the cause is the one the consequence's source decision states, in the 4.1.0 list; a record
// whose source decision states none is refused, never given one.
export function toV41(old, statedCause, causes41) {
  if (!statedCause) throw new Error(`${old.consequenceId}: its source decision states no cause; state it to convert it`);
  if (!causes41.includes(statedCause)) throw new Error(`${old.consequenceId}: ${statedCause} is not a 4.1.0 cause`);
  return withCause(old, statedCause, '4.1.0');
}

function withCause(old, cause, schemaVersion) {
  const out = {};
  for (const k of KEPT) if (k in old) out[k] = old[k];
  out.schemaVersion = schemaVersion;
  out.cause = cause;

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
