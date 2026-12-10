// consequence 4.0.0: the crosswalk covers every 3.0.0 field and category, each 3.0.0 record converts
// to a valid 4.0.0 record or is refused, a 3.0.0-only shape fails 4.0.0, and each 4.0.0 rule refuses
// what it guards.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import Ajv from 'ajv';
import addFormats from 'ajv-formats';
import { idOf, load, schemaFiles } from './lib.mjs';
import { publishedVersions } from './versions.mjs';
import { toV4 } from './consequence-crosswalk.mjs';

const REL = 'pm/consequence.schema.json';
const CROSSWALK = load('migrations/consequence-3.0.0-to-4.0.0.json');

function validator(schema) {
  const ajv = new Ajv({ strict: false, allErrors: true });
  addFormats(ajv);
  for (const rel of schemaFiles()) if (rel !== REL) ajv.addSchema(load(rel));
  return ajv.compile(schema);
}
const v3 = validator(JSON.parse(publishedVersions().published.get(`${REL}@3.0.0`).text));
const v4 = validator(load(REL));

const ID = 'https://example.org/example-contractor/pm-consequence/';
const DEC = 'https://example.org/example-contractor/pm-decision/DEC-2026-0042';
const base = (n, extra) => ({ $id: `${ID}CONSQ-2026-000${n}`, $schema: idOf(REL), schemaVersion: '3.0.0', consequenceId: `CONSQ-2026-000${n}`, severity: 'HIGH', sourceDecision: DEC, status: 'ASSESSED', ...extra });
const OLD = [
  base(1, { category: 'COORDINATION_CONFLICT', additionalCategories: ['SCHEDULE_DELAY', 'REWORK_REQUIRED'], scheduleImpact: { delayDays: 3, criticalPathImpact: true }, budgetImpact: { amount: 12500, currency: 'USD', isConfirmed: true, costType: 'direct', fundingSource: 'contingency' }, mitigationPlan: { description: 'resequence' }, timestamps: { identifiedAt: '2026-11-02T09:00:00Z' } }),
  base(2, { category: 'SCHEDULE_DELAY', additionalCategories: ['ACCESS_ISSUE'], scheduleImpact: { delayDays: -2 } }),
  base(3, { category: 'SAFETY_RISK', additionalCategories: ['REGULATORY_ISSUE'], safetyImpact: { riskLevel: 'high', mitigationRequired: true } }),
];

test('the crosswalk names every 3.0.0 field and category once, with a reason for each drop', () => {
  const s3 = JSON.parse(publishedVersions().published.get(`${REL}@3.0.0`).text);
  const nested = ['budgetImpact', 'scheduleImpact', 'safetyImpact', 'qualityImpact'];
  const fields = Object.keys(s3.properties).flatMap((k) => (nested.includes(k) ? Object.keys(s3.properties[k].properties).map((p) => `${k}.${p}`) : [k]));
  assert.deepEqual(CROSSWALK.fields.map((f) => f.from).sort(), fields.sort());
  assert.deepEqual(CROSSWALK.categories.map((c) => c.from).sort(), [...s3.definitions.consequenceCategory.enum].sort());
  for (const e of [...CROSSWALK.fields, ...CROSSWALK.categories]) {
    assert.ok(['kept', 'moved', 'derived', 'dropped'].includes(e.disposition), e.from);
    if (e.disposition === 'dropped') assert.ok(e.reason, `${e.from} is dropped without a reason`);
  }
  assert.ok(CROSSWALK.fields.find((f) => f.from === 'budgetImpact.currency').note.includes('default of USD is removed'));
});

test('every 3.0.0 record validates under 3.0.0 and converts to a valid 4.0.0 record', () => {
  for (const old of OLD) {
    assert.ok(v3(old), `${old.consequenceId} under 3.0.0: ${JSON.stringify(v3.errors)}`);
    const neu = toV4(old);
    assert.ok(v4(neu), `${old.consequenceId} under 4.0.0: ${JSON.stringify(v4.errors)}`);
  }
  const [one, two] = OLD.map(toV4);
  assert.deepEqual(one.effects.time, { direction: 'adverse', duration: 'PT72H', criticalPathImpact: true });
  assert.deepEqual(one.effects.cost.amount, { amount: '12500', currency: 'USD' });
  assert.equal(two.effects.time.direction, 'favourable');
  assert.equal(two.cause, 'ACCESS_ISSUE');
});

test('a 3.0.0-only shape fails 4.0.0', () => {
  for (const old of OLD) assert.equal(v4(old), false, old.consequenceId);
});

test('the converter refuses what a 3.0.0 record does not state', () => {
  assert.throws(() => toV4(base(4, { category: 'SCHEDULE_DELAY', scheduleImpact: { delayDays: 1 } })), /no cause/);
  assert.throws(() => toV4(base(5, { category: 'ACCESS_ISSUE', additionalCategories: ['MATERIAL_MISMATCH'], scheduleImpact: { delayDays: 1 } })), /two causes/);
  assert.throws(() => toV4(base(6, { category: 'ACCESS_ISSUE', budgetImpact: { amount: 900 } })), /no currency/);
  assert.throws(() => toV4(base(7, { category: 'ACCESS_ISSUE', qualityImpact: { reworkRequired: true } })), /no measured effect/);
});

const EXAMPLE = load('examples/pm/example.consequence.json');
const seeded = (fn) => { const r = structuredClone(EXAMPLE); fn(r); return v4(r); };
test('the seeded record validates and each 4.0.0 rule refuses what it guards', () => {
  assert.ok(v4(EXAMPLE), JSON.stringify(v4.errors));
  const refused = {
    'a negative amount': (r) => { r.effects.cost.amount.amount = '-4180.00'; },
    'an amount with no currency': (r) => { delete r.effects.cost.amount.currency; },
    'an amount as a number': (r) => { r.effects.cost.amount.amount = 4180; },
    'time in days': (r) => { r.effects.time.duration = 'P1D'; },
    'an effect with no direction': (r) => { delete r.effects.quality.direction; },
    'a first-pass yield change above 1': (r) => { r.effects.quality.firstPassYield = 1.5; },
    'negative emissions': (r) => { r.effects.environment.emissions.value = -0.31; },
    'a warranty effect': (r) => { r.effects.warranty = { direction: 'adverse' }; },
    'no effects': (r) => { r.effects = {}; },
    'a cause outside the enum': (r) => { r.cause = 'SCHEDULE_DELAY'; },
    'a stored status': (r) => { r.status = 'ASSESSED'; },
    'a 3.0.0 category': (r) => { r.category = 'COORDINATION_CONFLICT'; },
    'an embedded mitigation plan': (r) => { r.mitigationPlan = { description: 'resequence' }; },
  };
  for (const [what, fn] of Object.entries(refused)) assert.equal(seeded(fn), false, `${what} was accepted`);
});

test('the gate-record rework causes keep their spelling', () => {
  assert.ok(seeded((r) => { r.cause = 'not-measurable-at-gate'; }));
  assert.ok(seeded((r) => { r.cause = 'out-of-tolerance'; }));
});
