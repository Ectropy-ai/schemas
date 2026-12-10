// consequence 4.1.0: the cause list gains the causes the standard contract forms give for a change,
// each resting on a form read in its own text or on two public owners' reason codes; nothing is
// removed; and a 3.0.0 record converts only on the cause its source decision states.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import Ajv from 'ajv';
import addFormats from 'ajv-formats';
import { idOf, load, schemaFiles } from './lib.mjs';
import { publishedVersions } from './versions.mjs';
import { toV41 } from './consequence-crosswalk.mjs';

const REL = 'pm/consequence.schema.json';
const SCHEMA = load(REL);
const CAUSES = SCHEMA.definitions.cause.enum;
const CROSSWALK = load('migrations/consequence-cause-crosswalk.json');
const ADDED = [
  'OWNER_DIRECTED_CHANGE',
  'DIFFERING_SITE_CONDITION',
  'DESIGN_ERROR_OR_OMISSION',
  'OWNER_DELAY',
  'ADVERSE_WEATHER',
  'EXCEPTIONAL_EVENT',
  'VALUE_ENGINEERING',
  'QUANTITY_VARIANCE',
];

const ajv = new Ajv({ strict: false, allErrors: true });
addFormats(ajv);
for (const rel of schemaFiles()) if (rel !== REL) ajv.addSchema(load(rel));
const v41 = ajv.compile(SCHEMA);
const EXAMPLE = load('examples/pm/example.consequence.json');
const withCause = (cause) => ({ ...structuredClone(EXAMPLE), cause });

test('4.1.0 is additive: every 4.0.0 cause stays, and the eight added causes validate', () => {
  const v400 = JSON.parse(publishedVersions().published.get(`${REL}@4.0.0`).text);
  for (const c of v400.definitions.cause.enum) assert.ok(CAUSES.includes(c), `${c} was removed`);
  assert.deepEqual(CAUSES.filter((c) => !v400.definitions.cause.enum.includes(c)), ADDED);
  assert.equal(SCHEMA.version, '4.1.0');
  for (const c of [...v400.definitions.cause.enum, ...ADDED]) assert.ok(v41(withCause(c)), `${c}: ${JSON.stringify(v41.errors)}`);
});

test('an unknown cause, an effect given as a cause, and change in law are refused', () => {
  for (const c of ['OWNER_REQUEST', 'COST_INCREASE', 'SCHEDULE_DELAY', 'CHANGE_IN_LAW']) assert.equal(v41(withCause(c)), false, c);
});

test('the crosswalk has one row per cause, owner-directed change first, each in the one citation shape', () => {
  assert.equal(CROSSWALK.rows[0].cause, 'OWNER_DIRECTED_CHANGE');
  assert.deepEqual(CROSSWALK.rows.map((r) => r.cause).sort(), [...CAUSES].sort());
  for (const r of CROSSWALK.rows) {
    for (const p of r.provisions) for (const k of CROSSWALK.citationShape) assert.ok(p[k] !== undefined && p[k] !== '', `${r.cause}: a provision without ${k}`);
  }
});

test('each added cause rests on a form read in its own text or on two public owners', () => {
  const read = new Set(CROSSWALK.formsRead.map((f) => `${f.organization}|${f.designator}`));
  for (const c of ADDED) {
    const row = CROSSWALK.rows.find((r) => r.cause === c);
    const onReadForm = row.provisions.some((p) => read.has(`${p.organization}|${p.designator}`));
    const owners = new Set(row.ownerCodes.map((o) => o.owner)).size;
    assert.ok(onReadForm || owners >= 2, `${c} rests on neither`);
  }
  assert.ok(CROSSWALK.notAdded.some((n) => n.cause === 'CHANGE_IN_LAW'));
});

test('a provision is cited only from a form whose text was read', () => {
  const read = new Set(CROSSWALK.formsRead.map((f) => `${f.organization}|${f.designator}`));
  for (const r of CROSSWALK.rows) for (const p of r.provisions) assert.ok(read.has(`${p.organization}|${p.designator}`), `${r.cause}: ${p.designator} was not read`);
});

test('the overlaps are listed and nothing on the list is removed', () => {
  for (const o of CROSSWALK.overlaps) assert.ok(CAUSES.includes(o.cause), `${o.cause} was removed`);
});

// Nine sample 3.0.0 records whose single category is an effect, each with what its source decision
// states. Five state a cause; four do not and stay refused.
const ID = 'https://example.org/example-contractor/pm-consequence/';
const DEC = 'https://example.org/example-contractor/pm-decision/';
const SAMPLES = [
  ['0001', 'COST_INCREASE', 4350, 0, 'a material substitution, its reason not stated', null],
  ['0002', 'REWORK_REQUIRED', 3958, 1, 'owner-requested additional electrical outlets', 'OWNER_DIRECTED_CHANGE'],
  ['0003', 'COST_INCREASE', 4627, 0, 'a steel beam substitution, its reason not stated', null],
  ['0004', 'SCHEDULE_DELAY', 679, 1, 'a change order for a design change, not stating who directed it', null],
  ['0005', 'REWORK_REQUIRED', 1762, 2, 'an electrical panel conflict with an HVAC duct', 'COORDINATION_CONFLICT'],
  ['0006', 'COST_INCREASE', 2954, 0, 'a fire sprinkler head spacing conflict', 'COORDINATION_CONFLICT'],
  ['0007', 'REWORK_REQUIRED', 4688, 1, 'a fire sprinkler head spacing conflict', 'COORDINATION_CONFLICT'],
  ['0008', 'SCHEDULE_DELAY', 1970, 1, 'a steel delivery delay, not stating whose delivery', null],
  ['0009', 'COST_INCREASE', 2770, 0, 'a hot work permit extension request', 'REGULATORY_ISSUE'],
].map(([n, category, amount, delayDays, states, cause]) => ({
  old: {
    $id: `${ID}CONSQ-2026-${n}`,
    $schema: idOf(REL),
    schemaVersion: '3.0.0',
    consequenceId: `CONSQ-2026-${n}`,
    category,
    severity: 'LOW',
    sourceDecision: `${DEC}DEC-2026-${n}`,
    budgetImpact: { amount, currency: 'CAD', isConfirmed: true },
    scheduleImpact: { delayDays },
  },
  states,
  cause,
}));

test('the nine samples: five convert on the cause their decision states, four stay refused', () => {
  let converted = 0;
  for (const s of SAMPLES) {
    if (s.cause) {
      const r = toV41(s.old, s.cause, CAUSES);
      assert.ok(v41(r), `${s.old.consequenceId}: ${JSON.stringify(v41.errors)}`);
      assert.equal(r.cause, s.cause);
      converted += 1;
    } else {
      assert.throws(() => toV41(s.old, s.cause, CAUSES), /states no cause/, s.old.consequenceId);
    }
  }
  assert.equal(converted, 5);
});
