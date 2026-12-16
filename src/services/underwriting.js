'use strict';
/** Underwriting assessment + indicative premium engine (port of quote.py). Pure functions, no I/O. */
const { SPECS } = require('../data/specs');
const { getv, sourcesFor, LABEL } = require('./facts');
const insurers = require('../data/insurers.json');

// ---------- input sanitising: never trust the browser ----------
function sanitize(specName, raw = {}) {
  const spec = SPECS[specName].spec;
  const out = {};
  for (const f of spec) {
    const v = raw[f.k];
    if (f.t === 'n') {
      const n = Number(v);
      out[f.k] = Number.isFinite(n) ? Math.min(f.hi, Math.max(f.lo, n)) : f.d;
    } else if (f.t === 's') out[f.k] = f.o.includes(v) ? v : f.d;
    else if (f.t === 'm') out[f.k] = Array.isArray(v) ? v.filter((x) => f.o.includes(x)) : [];
    else out[f.k] = typeof v === 'string' ? v.slice(0, 80) : '';
  }
  return out;
}

const EXPECTED = {
  Motor: ['ncb_max_pct', 'excess_by_vehicle_age', 'max_driver_age'],
  'Health (individual / family)': ['max_entry_age', 'waiting_days', 'loading_over_age', 'copay_pct'],
  Travel: ['max_age'],
  'Personal Accident': ['max_entry_age'],
};
['Life - Term', 'Life - Endowment / Savings', 'Critical Illness'].forEach((c) => {
  EXPECTED[c] = ['max_entry_age', 'min_sum_assured', 'max_term', 'free_look_days'];
});

// ---------- general risk profile ----------
function riskProfile(specName, p) {
  const indicators = SPECS[specName].ind(p).map(([level, text, need]) => ({ level, text, need }));
  const high = indicators.filter((i) => i.level === 'high').length;
  const med = indicators.filter((i) => i.level === 'med').length;
  const band = high >= 2 ? 'High' : high === 1 || med >= 3 ? 'Elevated' : 'Standard';
  const summary = { High: 'High - expect referral and special terms', Elevated: 'Elevated - some items need underwriter review', Standard: 'Standard - few risk flags' }[band];
  const score = Math.min(100, high * 28 + med * 11 + indicators.filter((i) => i.level === 'ok').length * 0);
  const needs = [...new Set(indicators.map((i) => i.need).filter(Boolean))];
  return { band, summary, score, indicators, needs };
}

// ---------- per-insurer assessment against THAT insurer's published terms ----------
function assess(insurer, specName, p) {
  const cfg = SPECS[specName];
  const G = (t) => getv(insurer, cfg.fc, t);
  const r = { parts: [], loading: 0, ncbCap: G('ncb_max_pct'), notes: [] };
  const ok = [];
  const bad = [];
  const check = (val, lim, label, upper = true) => {
    if (lim === null || lim === undefined) return;
    const pass = upper ? val <= lim : val >= lim;
    (pass ? ok : bad).push(`${label} ${fmt(val)} vs published ${upper ? 'limit' : 'minimum'} ${fmt(lim)}`);
  };
  const age = cfg.age ? cfg.age(p) : null;
  const term = cfg.term ? cfg.term(p) : null;
  const basis = cfg.basis(p);

  if (age !== null) {
    check(age, G('max_entry_age'), 'age');
    check(age, G('max_age'), 'age');
    check(age, G('min_entry_age'), 'age', false);
    if (term && G('max_age_maturity')) check(age + term, G('max_age_maturity'), 'age at maturity');
  }
  if (term) { check(term, G('max_term'), 'term'); check(term, G('min_term'), 'term', false); }
  if (basis) { check(basis, G('max_sum_assured'), 'sum assured/insured'); check(basis, G('min_sum_assured'), 'sum assured/insured', false); }
  if (G('survey_required_above') && basis >= G('survey_required_above')) r.notes.push(`Survey / valuation required (value Rs ${fmt(basis)} is at/above Rs ${fmt(G('survey_required_above'))})`);
  if (G('medical_above_sa') && /^(Life|Critical)/.test(specName) && basis >= G('medical_above_sa')) r.notes.push(`Medical exam required (Rs ${fmt(basis)} is at/above Rs ${fmt(G('medical_above_sa'))})`);
  if (G('free_look_days')) r.notes.push(`Free-look period ${G('free_look_days')} days`);
  if (G('grace_days')) r.notes.push(`Grace period ${G('grace_days')} days`);

  if (specName === 'Motor') {
    const vage = new Date().getFullYear() - p.year;
    const ex = G('excess_by_vehicle_age');
    if (ex) {
      const amt = Math.max(0, ...ex.filter(([a]) => vage >= a).map(([, rs]) => rs));
      if (amt) r.parts.push([`Vehicle ${vage} years old`, amt]);
    }
    if (p.vtype === 'Motorcycle' && G('excess_motorcycle')) r.parts.push(['Motorcycle', G('excess_motorcycle')]);
    if (p.usage.startsWith('Hire') && G('excess_hire')) r.parts.push(['Hire use', G('excess_hire')]);
    if (p.usage.startsWith('Rental') && G('excess_rental')) r.parts.push(['Rental use', G('excess_rental')]);
    const yd = G('young_driver_age');
    const ye = G('young_driver_excess');
    if (yd && ye && p.dage < yd) r.parts.push([`Driver under ${yd}`, ye]);
    const md = G('max_driver_age');
    if (md !== null) (p.dage < md ? ok : bad).push(`driver age ${p.dage} vs published limit below ${md}`);
    if (G('tppd_limit')) r.notes.push(`Third-party property limit Rs ${fmt(G('tppd_limit'))}`);
  }
  if (cfg.healthLike && age !== null) {
    const lo = G('loading_over_age');
    if (lo && age >= lo[0]) { r.loading = Number(lo[1]); r.notes.push(`Published age loading ${lo[1]}% (age ${lo[0]}+)`); }
    if (G('waiting_days')) r.notes.push(`Waiting period ${G('waiting_days')} days`);
    if (G('copay_pct')) r.notes.push(`Co-payment ${G('copay_pct')}%`);
  }
  r.excessApplies = specName === 'Motor';
  r.excessPublished = ['excess_by_vehicle_age', 'excess_motorcycle', 'excess_hire', 'excess_rental'].some((t) => G(t) !== null && G(t) !== undefined);
  r.excess = r.parts.reduce((s, [, v]) => s + v, 0);
  r.status = bad.length ? 'Outside published limits' : ok.length ? 'Within published limits' : 'Limits not published';
  r.checks = [...ok.map((t) => ({ pass: true, text: t })), ...bad.map((t) => ({ pass: false, text: t }))];
  r.gaps = (EXPECTED[specName] || ['min_premium_rs', 'survey_required_above']).filter((t) => G(t) === null || G(t) === undefined).map((t) => LABEL[t] || t);
  r.sources = sourcesFor(insurer, cfg.fc);
  r.minPremium = G('min_premium_rs');
  return r;
}

// ---------- indicative premium (placeholder rate unless a REAL quote is supplied) ----------
function premium(specName, p, A, { quoted = 0, rate, levy = 0 } = {}) {
  const cfg = SPECS[specName];
  if (quoted > 0) return { base: quoted, loading: 0, addons: 0, ncb: 0, minApplied: false, levies: 0, total: quoted, real: true };
  const thirdParty = specName === 'Motor' && String(p.cover).startsWith('Third');
  const r = rate ?? (thirdParty ? 1.0 : cfg.base);
  const base = cfg.mode === 'per_day' ? r * (p.days || 1) * (p.travellers || 1) : (r / 100) * cfg.basis(p);
  const loaded = base * (1 + A.loading / 100);
  const ncbPct = specName === 'Motor' ? (A.ncbCap !== null && A.ncbCap !== undefined ? Math.min(p.ncb || 0, A.ncbCap) : p.ncb || 0) : 0;
  const ncb = (ncbPct / 100) * loaded;
  const raw = loaded - ncb;
  const floor = A.minPremium || cfg.minp;
  const sub = Math.max(raw, floor);
  const levies = (sub * levy) / 100;
  return { base, loading: loaded - base, addons: 0, ncb: -ncb, minApplied: sub > raw, levies, total: sub + levies, real: false };
}

const offers = (specName, insurer) => {
  const o = SPECS[specName].offeredBy;
  return o === 'both' || insurer.type.includes(o);
};

/** Full pipeline used by /api/quote and the PDF route. */
function runQuote({ category, answers, levy = 0, quotes = {} }) {
  const p = sanitize(category, answers);
  const lev = Math.min(50, Math.max(0, Number(levy) || 0));
  const profile = riskProfile(category, p);
  const list = insurers.filter((i) => offers(category, i)).map((i) => {
    const A = assess(i.name, category, p);
    const q = premium(category, p, A, { quoted: Number(quotes[i.name]) || 0, levy: lev });
    return { insurer: i.name, type: i.type, url: i.url, assessment: A, premium: q };
  });
  const rank = { 'Within published limits': 0, 'Limits not published': 1, 'Outside published limits': 2 };
  list.sort((a, b) => rank[a.assessment.status] - rank[b.assessment.status] || a.premium.total - b.premium.total);
  const anyReal = list.some((x) => x.premium.real);
  return {
    category, answers: p, levy: lev, profile, results: list, anyRealQuote: anyReal,
    basisNote: anyReal
      ? 'Insurers with a real quote use that figure; the rest show a placeholder estimate.'
      : `Placeholder estimate: the same assumed rate (${SPECS[category].base} ${SPECS[category].unit}) for every insurer. Enter real quotes to compare prices.`,
  };
}

const fmt = (n) => Number(n).toLocaleString('en-LK', { maximumFractionDigits: 0 });

module.exports = { sanitize, riskProfile, assess, premium, runQuote, offers };
