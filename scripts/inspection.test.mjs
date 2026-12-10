// inspection 3.1.0: every 3.0.0 inspection validates unchanged, a measurement keyed to its limit validates, and
// each 3.1.0 rule refuses what it guards.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import Ajv from 'ajv';
import addFormats from 'ajv-formats';
import { load, schemaFiles } from './lib.mjs';
import { publishedVersions } from './versions.mjs';

const REL = 'pm/inspection.schema.json';

function validator(schema) {
  const ajv = new Ajv({ strict: false, allErrors: true });
  addFormats(ajv);
  for (const rel of schemaFiles()) if (rel !== REL) ajv.addSchema(load(rel));
  return ajv.compile(schema);
}
const v30 = validator(JSON.parse(publishedVersions().published.get(`${REL}@3.0.0`).text));
const v31 = validator(load(REL));
const OLD = load('examples/pm/example.inspection.json');
const FA = load('examples/pm/example.inspection.first-article.json');
const BEND = load('examples/pm/example.inspection.bend-angle.json');
const copy = (doc) => JSON.parse(JSON.stringify(doc));
const seed = (doc, change) => { const d = copy(doc); change(d); return d; };

test('3.1.0 is additive: a 3.0.0 inspection, with a free-text unit and tolerance, validates under both', () => {
  const old = seed(OLD, (d) => { d.checklist = [{ item: 'Sleeve offset', result: 'pass', measurement: { value: 25, unit: 'mm', tolerance: '+/-5 mm' } }]; });
  for (const doc of [OLD, old]) {
    assert.ok(v30(doc), JSON.stringify(v30.errors));
    assert.ok(v31(doc), JSON.stringify(v31.errors));
  }
});

test('a first article of the rod lengths in MMT and a bend angle in DD validate, each keyed to its limit and item', () => {
  for (const doc of [FA, BEND]) assert.ok(v31(doc), JSON.stringify(v31.errors));
  assert.equal(FA.type, 'FIRST_ARTICLE');
  assert.equal(v30(FA), false, 'FIRST_ARTICLE is new in 3.1.0');
});

test('FIRST_ARTICLE is one value with one meaning', () => {
  const types = load(REL).definitions.inspectionType.enum;
  assert.equal(types.filter((t) => t.startsWith('FIRST_ARTICLE')).length, 1);
});

test('each 3.1.0 rule refuses what it guards', () => {
  const m = (d) => d.checklist[0].measurement;
  const refused = [
    ['a measurement quantity without its uom', seed(FA, (d) => { delete m(d).quantity.uom; })],
    ['a limitRef without its target', seed(FA, (d) => { delete m(d).limitRef.target; })],
    ['an inspectionType outside the enum', seed(FA, (d) => { d.type = 'FIRST_ARTICLE_DELTA'; })],
    ['a measurement with limitRef and no itemRef', seed(FA, (d) => { delete m(d).itemRef; })],
    ['a target naming both a parameter and a bend', seed(BEND, (d) => { m(d).limitRef.target.propertyUri = 'https://example.org/p'; })],
    ['a target naming neither a parameter nor a bend', seed(BEND, (d) => { delete m(d).limitRef.target.bend; })],
    ['a limitRef whose record is not an https record id', seed(FA, (d) => { m(d).limitRef.recordId = 'urn:example:limits:x'; })],
  ];
  for (const [what, doc] of refused) assert.equal(v31(doc), false, `accepts ${what}`);
});
