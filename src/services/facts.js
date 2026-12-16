'use strict';
/**
 * Underwriting facts per insurer.
 *  (1) seed facts verified by hand from PUBLIC policy documents (src/data/facts.json)
 *  (2) optional auto-extracted facts (src/data/facts.auto.json, produced offline - see README)
 * Anything missing is reported as "not published - ask the insurer". Nothing is assumed.
 */
const insurers = require('../data/insurers.json');
const verified = require('../data/facts.json');

let auto = [];
try { auto = require('../data/facts.auto.json'); } catch { /* optional file */ }

const LABEL = {
  ncb_max_pct: 'Max no-claim bonus', excess_by_vehicle_age: 'Excess by vehicle age', max_driver_age: 'Driver age limit',
  max_entry_age: 'Maximum entry age', waiting_days: 'Waiting period (days)', loading_over_age: 'Age loading',
  medical_above_sa: 'Medical exam threshold', max_age: 'Maximum age', min_premium_rs: 'Minimum premium',
  excess_hire: 'Hire excess', excess_rental: 'Rental excess', excess_motorcycle: 'Motorcycle excess',
  young_driver_age: 'Young driver age', young_driver_excess: 'Young driver excess', tppd_limit: 'Third-party property limit',
  copay_pct: 'Co-payment %', min_entry_age: 'Minimum entry age', ncb_pct_per_year: 'NCB per year',
  max_age_maturity: 'Max age at maturity', min_sum_assured: 'Minimum sum assured', max_sum_assured: 'Maximum sum assured',
  min_term: 'Minimum term (yrs)', max_term: 'Maximum term (yrs)', free_look_days: 'Free-look days',
  grace_days: 'Grace period (days)', survey_required_above: 'Survey required above (Rs)',
};

const names = insurers.map((i) => i.name);
const same = (a, b) => {
  const x = String(a).toLowerCase();
  const y = String(b).toLowerCase();
  return x.includes(y) || y.includes(x);
};
const canonical = (n) => names.find((x) => same(x, n)) || n;

const VERIFIED = 'Verified from source';
const rows = [
  ...verified.map((f) => ({ ...f, origin: VERIFIED, snippet: f.note || '' })),
  ...auto.map((f) => ({ ...f, origin: f.origin || 'Auto-extracted - verify' })),
]
  .map((f) => ({ ...f, insurer: canonical(f.insurer), label: LABEL[f.topic] || f.topic }))
  .sort((a, b) => (a.origin !== VERIFIED) - (b.origin !== VERIFIED)); // verified rows win in getv()

/** First (verified-first) value for insurer + topic within the given categories (+ "General"). */
function getv(insurer, cats, topic) {
  const allowed = new Set([...cats, 'General']);
  const r = rows.find((f) => same(f.insurer, insurer) && f.topic === topic && allowed.has(f.category));
  return r ? r.value : null;
}

const sourcesFor = (insurer, cats) => {
  const allowed = new Set([...cats, 'General']);
  return [...new Set(rows.filter((f) => same(f.insurer, insurer) && allowed.has(f.category) && f.source).map((f) => f.source))];
};

module.exports = { rows, getv, sourcesFor, same, canonical, LABEL, VERIFIED, names };
