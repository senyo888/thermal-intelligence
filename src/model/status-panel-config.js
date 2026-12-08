// SPDX-License-Identifier: GPL-3.0-only
const forbidden = new Set(['__proto__', 'prototype', 'constructor']);
const entity = /^[a-z0-9_]+\.[a-z0-9_]+$/;
export const STATUS_TONES = ['neutral', 'active', 'warning', 'error'];
export const STATUS_KINDS = ['custom', 'temperature', 'humidity', 'trend', 'valve', 'energy', 'power'];
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
function text(value, name, max = 120) {
  if (typeof value !== 'string' || !value.trim() || value.length > max || /[\u0000-\u001f\u007f<>]/u.test(value)) throw Error(`${name} must be bounded plain text.`);
}
function plain(value, depth = 0, budget = {left:20000}) {
  if (--budget.left < 0 || depth > 12) throw Error('Status panels exceed the configuration limit.');
  if (value === null || ['string','boolean','undefined'].includes(typeof value) || typeof value === 'number' && Number.isFinite(value)) return;
  if (!record(value) && !Array.isArray(value) || ![Object.prototype, Array.prototype, null].includes(Object.getPrototypeOf(value))) throw Error('Status panels must contain plain configuration data.');
  for (const [key, descriptor] of Object.entries(Object.getOwnPropertyDescriptors(value))) {
    if (forbidden.has(key) || !Object.hasOwn(descriptor, 'value')) throw Error('Status panels must contain plain configuration data.');
    plain(descriptor.value, depth + 1, budget);
  }
}
function states(rows) {
  if (rows === undefined) return;
  if (!Array.isArray(rows) || rows.length > 32) throw Error('Use at most 32 status labels per reading.');
  const seen = new Set();
  for (const row of rows) {
    if (!record(row) || !['string','boolean','number'].includes(typeof row.value) || typeof row.value === 'number' && !Number.isFinite(row.value)) throw Error('Status values must be text, booleans or finite numbers.');
    if (typeof row.value === 'string') {
      text(row.value, 'Status value');
      if (['unknown','unavailable'].includes(row.value)) throw Error('Unknown and unavailable cannot be relabelled as a status.');
    }
    const key = JSON.stringify([typeof row.value, row.value]);
    if (seen.has(key)) throw Error('Status values must be unique.');
    seen.add(key); text(row.label, 'Status label');
    if (row.description !== undefined) text(row.description, 'Status explanation', 800);
    if (row.tone !== undefined && !STATUS_TONES.includes(row.tone)) throw Error('Choose a supported status tone.');
  }
}
function source(row) {
  if (!record(row) || typeof row.entity !== 'string' || row.entity !== '' && !entity.test(row.entity)) throw Error('A status source requires an entity ID or an empty setup source.');
  for (const field of ['attribute','unit_attribute','climate_attribute','ready_attribute']) if (row[field] !== undefined) {
    text(row[field], 'Status attribute', 240);
    if (row[field].split('.').some(part => !/^\w+$/.test(part) || forbidden.has(part))) throw Error('Invalid status attribute path.');
  }
  if (row.kind !== undefined && !STATUS_KINDS.includes(row.kind)) throw Error('Choose a supported status reading kind.');
  if (row.unit !== undefined) text(row.unit, 'Status unit', 30);
  if (row.unit_attribute !== undefined && (!row.attribute || !row.kind || row.kind === 'custom')) throw Error('A status unit attribute requires a typed measurement attribute.');
  if (row.max_age_seconds !== undefined && (typeof row.max_age_seconds !== 'number' || !Number.isFinite(row.max_age_seconds) || row.max_age_seconds <= 0)) throw Error('Status maximum age must be a positive number.');
}

// The editor may retain malformed JSON drafts, but must not evaluate accessors to copy them.
export function assertStatusPanelData(value) { plain(value); }

/** Bounded display-only data. Unknown plain fields survive; no executable actions. */
export function normalizeStatusPanels(value) {
  plain(value);
  if (!Array.isArray(value) || value.length > 16) throw Error('Use at most 16 status panels.');
  const ids = new Set();
  return value.map(panel => {
    if (!record(panel) || typeof panel.id !== 'string' || !/^[a-z0-9_-]{1,64}$/.test(panel.id) || ids.has(panel.id)) throw Error('Status panels need unique short IDs.');
    ids.add(panel.id); text(panel.label, 'Panel label');
    if (panel.icon !== undefined && (typeof panel.icon !== 'string' || !/^[a-z0-9_-]+:[a-z0-9_-]+$/i.test(panel.icon))) throw Error('Choose a named status icon.');
    if (panel.description !== undefined) text(panel.description, 'Panel explanation', 800);
    source(panel.source); states(panel.states);
    if (panel.details !== undefined && (!Array.isArray(panel.details) || panel.details.length > 12)) throw Error('Use at most 12 supporting readings per panel.');
    for (const detail of panel.details ?? []) { text(detail?.label, 'Reading label'); source(detail); states(detail.states); }
    return structuredClone(panel);
  });
}
