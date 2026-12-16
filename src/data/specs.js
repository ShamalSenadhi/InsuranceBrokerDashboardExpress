'use strict';
/**
 * Underwriting specifications (port of uwspec.py).
 * For every insurance class: the proposal-form questions (grouped), how the
 * sum insured / premium basis is derived, which published insurer terms matter,
 * and GENERAL risk indicators. Indicators help prepare a case - they are NOT insurer rules.
 */
const YEAR = new Date().getFullYear();

// ---- field builders (JSON-serialisable so the browser can render forms from them) ----
const S = (k, l, o, d = null, g = 'Cover & basics') => ({ k, l, t: 's', o, d: d ?? o[0], g });
const N = (k, l, lo, hi, d, step = 1, g = 'Cover & basics') => ({ k, l, t: 'n', lo, hi, d, step, g });
const Y = (k, l, g = 'Risk & history', d = 'No') => ({ k, l, t: 's', o: ['No', 'Yes'], d, g });
const M = (k, l, o, g = 'Options') => ({ k, l, t: 'm', o, d: [], g });
const T = (k, l, g = 'Cover & basics') => ({ k, l, t: 't', d: '', g });

const CONDITIONS = ['Diabetes', 'Hypertension', 'Heart disease', 'Cancer (history)', 'Asthma / lung disease', 'Kidney disease', 'Mental health condition', 'Other long-term condition'];
const HEALTH_RISK = [
  Y('surg', 'Surgery or hospital stay in last 5 years'),
  Y('meds', 'Regular medication'),
  Y('famhist', 'Family history of heart disease, cancer or diabetes'),
  M('cond', 'Existing medical conditions (leave empty if none)', CONDITIONS, 'Health'),
  N('height', 'Height (cm)', 100, 220, 170, 1, 'Health'),
  N('weight', 'Weight (kg)', 25, 200, 70, 1, 'Health'),
];

// ---- indicators: [level, text, documentNeeded] ----
const I = (level, text, need = '') => [level, text, need];
const lv = (high, med) => (high ? 'high' : med ? 'med' : 'ok');
const bmi = (p) => (p.height && p.weight ? Math.round((p.weight / ((p.height / 100) ** 2)) * 10) / 10 : null);

function indHealth(p) {
  const r = [];
  const a = p.age;
  const b = bmi(p);
  r.push(I(lv(a >= 60, a >= 45), `Age ${a}`, a >= 50 ? 'Medical reports' : ''));
  if (b) r.push(I(lv(b >= 35 || b < 17, b >= 30 || b < 18.5), `BMI ${b}`, b >= 30 ? 'Height / weight confirmation' : ''));
  if (p.smoker === 'Yes') r.push(I('high', 'Smoker', 'Smoking history'));
  (p.cond || []).forEach((c) => r.push(I('high', `Declared condition: ${c}`, `Doctor's report for ${c}`)));
  [['surg', 'Surgery / hospital stay (5 yrs)'], ['meds', 'Regular medication']].forEach(([k, t]) => {
    if (p[k] === 'Yes') r.push(I('med', t, 'Details and discharge summaries'));
  });
  if (p.famhist === 'Yes') r.push(I('med', 'Family history', "Relatives' conditions and ages"));
  return r;
}

function indMotor(p) {
  const r = [];
  const v = YEAR - p.year;
  r.push(I(lv(v > 15, v > 10), `Vehicle ${v} years old`, v > 15 ? 'Survey / valuation' : ''));
  r.push(I(lv(p.dage >= 70, p.dage < 25), `Main driver age ${p.dage}`));
  r.push(I(lv(p.claims >= 2, p.claims === 1), `${p.claims} claim(s) in 3 years`, p.claims ? 'Claim history letter' : ''));
  if (p.convict === 'Yes') r.push(I('high', 'Traffic convictions / endorsements', 'Licence record'));
  if (p.cancelled === 'Yes') r.push(I('high', 'Previously cancelled / refused / special terms', 'Reason and previous insurer letter'));
  if (p.modif === 'Yes') r.push(I('med', 'Modified / non-standard parts', 'Details and photos'));
  if (String(p.reg).startsWith('Imported')) r.push(I('high', 'Unregistered imported vehicle', 'Customs / import documents'));
  if (!String(p.usage).startsWith('Private')) r.push(I('med', `Use: ${p.usage}`, 'Permit / business details'));
  if (p.value > 20000000) r.push(I('high', 'High value vehicle (over Rs 20m)', 'Survey / valuation'));
  if (String(p.park).startsWith('Street')) r.push(I('med', 'Parked on the street'));
  if (String(p.mileage).startsWith('Over')) r.push(I('med', 'High annual mileage'));
  if (p.fin === 'Yes') r.push(I('info', 'Leased / financed', 'Financier details (interest to be noted)'));
  return r;
}

function indLife(p) {
  const r = indHealth(p);
  const inc = p.income || 0;
  const sa = p.sa || 0;
  const occ = String(p.occ || '');
  if (occ.startsWith('High')) r.push(I('high', 'Hazardous occupation', 'Employer letter and duties'));
  else if (occ.startsWith('Medium')) r.push(I('med', 'Field / driving occupation'));
  if (p.hobby === 'Yes') r.push(I('high', 'Hazardous hobbies', 'Activity details'));
  if (p.abroad === 'Yes') r.push(I('med', 'Lives or works abroad', 'Residence / visa details'));
  if (inc && sa / Math.max(inc, 1) > 15) r.push(I('high', `Sum assured is ${Math.round(sa / inc)}x annual income`, 'Financial underwriting: income proof'));
  else if (inc && sa / Math.max(inc, 1) > 10) r.push(I('med', `Sum assured is ${Math.round(sa / inc)}x annual income`, 'Income proof'));
  if ((p.existing || 0) + sa > 25000000) r.push(I('med', 'Large total life cover with all insurers', 'Details of existing policies'));
  return r;
}

const LIFE_COMMON = [
  N('age', 'Age (next birthday)', 18, 80, 32),
  S('gender', 'Gender', ['Male', 'Female']),
  Y('smoker', 'Smoker (last 12 months)', 'Risk & history'),
  S('occ', 'Occupation risk', ['Low (office)', 'Medium (field / driving)', 'High (hazardous)'], null, 'Risk & history'),
  Y('hobby', 'Hazardous hobbies (diving, racing, climbing...)'),
  Y('abroad', 'Lives or works abroad'),
  N('income', 'Annual income (Rs)', 0, 1000000000, 3000000, 100000, 'Risk & history'),
  N('existing', 'Existing life cover with all insurers (Rs)', 0, 1000000000, 0, 500000, 'Risk & history'),
  ...HEALTH_RISK,
];
const LIFE_DOCS = 'NIC copy, proposal and health questionnaire, income proof for larger sums, medical reports if requested.';
const LIFE_RIDERS = M('addons', 'Riders wanted', ['Critical illness rider', 'Accidental death', 'Waiver of premium', 'Hospital cash']);

/**
 * offeredBy: 'general' | 'life' | 'both' -> which insurer types (insurers.json "type") can write this class.
 * fc: fact categories whose published terms apply. mode: 'pct' (rate % of basis) or 'per_day'.
 */
const mk = (o) => ({ age: null, term: null, mode: 'pct', ...o });

const SPECS = {
  Motor: mk({
    grp: 'General', offeredBy: 'general', fc: ['Motor'], unit: '% of vehicle value / yr', base: 3.0, minp: 15000, icon: '🚗',
    spec: [
      S('vtype', 'Vehicle type', ['Car', 'SUV / Jeep', 'Van', 'Motorcycle', 'Three-wheeler', 'Lorry / goods', 'Bus']),
      T('make', 'Make and model (optional)'),
      N('year', 'Year of manufacture', 1985, YEAR, 2018),
      N('value', 'Market value (Rs)', 100000, 500000000, 6000000, 100000),
      S('cover', 'Cover', ['Comprehensive', 'Third-party only']),
      S('usage', 'Usage', ['Private', 'Hire / rent', 'Rental (self-drive)', 'Commercial / goods']),
      N('cc', 'Engine capacity (cc)', 50, 8000, 1500, 50),
      S('fuel', 'Fuel', ['Petrol', 'Diesel', 'Hybrid', 'Electric']),
      N('dage', 'Main driver age', 18, 90, 35, 1, 'Risk & history'),
      N('licyrs', 'Years holding a licence', 0, 70, 10, 1, 'Risk & history'),
      N('claims', 'Claims in last 3 years', 0, 10, 0, 1, 'Risk & history'),
      N('ncb', 'Current no-claim bonus % (from last policy)', 0, 75, 0, 5, 'Risk & history'),
      Y('convict', 'Traffic convictions / endorsements (5 yrs)'),
      Y('cancelled', 'Policy ever cancelled, refused or special terms'),
      Y('modif', 'Modified or non-standard parts'),
      S('reg', 'Registration', ['Registered locally', 'Imported - not yet registered'], null, 'Risk & history'),
      S('park', 'Overnight parking', ['Garage / gated', 'Street / open'], null, 'Options'),
      S('mileage', 'Annual mileage', ['Under 10,000 km', '10,000-20,000 km', 'Over 20,000 km'], null, 'Options'),
      Y('fin', 'Leased / financed', 'Options'),
      S('area', 'Main area of use', ['Colombo / Western', 'Other urban', 'Rural / hill country'], null, 'Options'),
      M('addons', 'Cover wanted', ['Windscreen / glass', 'Flood / natural disaster', 'Riot / strike', 'Roadside / towing', 'Replacement vehicle', 'Agreed value']),
    ],
    basis: (p) => p.value, ind: indMotor,
    docs: 'Vehicle registration (CR), driving licence, previous policy / NCB letter, valuation or survey if requested.',
  }),

  'Health (individual / family)': mk({
    grp: 'Life & Health', offeredBy: 'both', fc: ['Health'], unit: '% of cover limit per person / yr', base: 1.5, minp: 10000, icon: '🩺', healthLike: true,
    spec: [
      N('age', 'Age of main person', 0, 90, 35),
      N('persons', 'People to cover (incl. you)', 1, 10, 1),
      N('spouse', 'Spouse age (0 if none)', 0, 90, 0),
      N('kids', 'Number of children', 0, 8, 0),
      N('limit', 'Cover limit per person (Rs)', 100000, 100000000, 1000000, 100000),
      S('plan', 'Plan type', ['Inpatient only', 'Inpatient + outpatient (OPD)']),
      S('room', 'Room entitlement', ['Ward', 'Semi-private', 'Private']),
      Y('smoker', 'Smoker'), Y('alc', 'Regular alcohol use'),
      ...HEALTH_RISK,
      M('addons', 'Extras wanted', ['Outpatient (OPD)', 'Maternity', 'Dental / optical', 'Overseas treatment', 'Ambulance']),
      Y('preg', 'Pregnancy planned within 2 years', 'Options'),
    ],
    basis: (p) => p.limit * p.persons, ind: indHealth,
    docs: 'NIC / passport, health declaration, medical reports if requested.',
    age: (p) => p.age,
  }),

  'Life - Term': mk({
    grp: 'Life & Health', offeredBy: 'life', fc: ['Life (term)', 'Life'], unit: '% of sum assured / yr', base: 0.2, minp: 6000, icon: '🛡️',
    spec: [N('sa', 'Sum assured (Rs)', 500000, 500000000, 5000000, 500000), N('term', 'Policy term (years)', 5, 40, 20), ...LIFE_COMMON, LIFE_RIDERS],
    basis: (p) => p.sa, ind: indLife, docs: LIFE_DOCS, age: (p) => p.age, term: (p) => p.term,
  }),

  'Life - Endowment / Savings': mk({
    grp: 'Life & Health', offeredBy: 'life', fc: ['Life (term)', 'Life'], unit: '% of sum assured / yr', base: 4.0, minp: 12000, icon: '🌱',
    spec: [
      N('sa', 'Sum assured at maturity (Rs)', 500000, 500000000, 3000000, 500000),
      N('term', 'Policy term (years)', 5, 40, 15),
      N('ppt', 'Premium paying term (years)', 1, 40, 15),
      S('freq', 'Premium frequency', ['Monthly', 'Quarterly', 'Half-yearly', 'Yearly', 'Single']),
      S('goal', 'Goal', ['Savings', 'Child education', 'Retirement', 'Mortgage cover']),
      ...LIFE_COMMON, LIFE_RIDERS,
    ],
    basis: (p) => p.sa, ind: indLife, docs: LIFE_DOCS, age: (p) => p.age, term: (p) => p.term,
  }),

  'Critical Illness': mk({
    grp: 'Life & Health', offeredBy: 'both', fc: ['Health', 'Life (term)', 'Life'], unit: '% of sum assured / yr', base: 0.6, minp: 8000, icon: '❤️‍🩹',
    spec: [
      N('sa', 'Sum assured (Rs)', 250000, 200000000, 2000000, 250000),
      N('term', 'Policy term (years)', 5, 40, 20),
      S('illn', 'Number of illnesses covered', ['Basic (10-20)', 'Standard (30-40)', 'Comprehensive (50+)']),
      ...LIFE_COMMON.filter((x) => ['age', 'gender', 'smoker', 'occ', 'income'].includes(x.k)),
      ...HEALTH_RISK,
    ],
    basis: (p) => p.sa, ind: indLife, docs: LIFE_DOCS, age: (p) => p.age, term: (p) => p.term,
  }),

  'Personal Accident': mk({
    grp: 'General', offeredBy: 'general', fc: ['Personal Accident'], unit: '% of sum insured / yr', base: 0.3, minp: 3000, icon: '🦺',
    spec: [
      N('age', 'Age', 1, 90, 35),
      N('si', 'Sum insured (Rs)', 100000, 200000000, 2000000, 100000),
      S('occ', 'Occupation class', ['1 - Office / clerical', '2 - Field / light manual', '3 - Heavy manual / hazardous']),
      S('scope', 'Cover scope', ['24 hours worldwide', 'Occupational only', 'Travel only']),
      Y('sport', 'Risky sports (motor racing, diving, mountaineering)', 'Risk & history'),
      Y('disab', 'Existing disability', 'Risk & history'),
      M('addons', 'Benefits wanted', ['Accidental death', 'Permanent disability', 'Medical expenses', 'Hospital cash', 'Weekly benefit']),
    ],
    basis: (p) => p.si,
    ind: (p) => [
      I(lv(p.occ[0] === '3', p.occ[0] === '2'), `Occupation class ${p.occ[0]}`, 'Duties description'),
      I(lv(p.age > 65, p.age > 55), `Age ${p.age}`),
      I(p.sport === 'Yes' ? 'high' : 'ok', 'Risky sports', 'Activity details'),
      I(p.disab === 'Yes' ? 'high' : 'ok', 'Existing disability', 'Medical details'),
    ],
    docs: 'NIC copy, occupation details.', age: (p) => p.age,
  }),

  Travel: mk({
    grp: 'General', offeredBy: 'general', fc: ['Travel'], unit: 'Rs per person per day', base: 500.0, minp: 2000, mode: 'per_day', icon: '✈️',
    spec: [
      S('trip', 'Trip type', ['Single trip', 'Annual multi-trip']),
      S('region', 'Destination', ['Asia', 'Europe / Schengen', 'USA / Canada', 'Worldwide']),
      N('days', 'Trip length (days)', 1, 365, 10),
      N('travellers', 'Travellers', 1, 10, 1),
      N('age', "Oldest traveller's age", 0, 90, 35),
      S('medical', 'Medical cover (USD)', ['50,000', '100,000', '250,000']),
      S('purpose', 'Purpose', ['Leisure', 'Business', 'Study', 'Pilgrimage', 'Work abroad']),
      N('tripcost', 'Prepaid trip cost (Rs)', 0, 50000000, 500000, 50000),
      Y('adv', 'Adventure sports', 'Risk & history'),
      Y('preex', 'Pre-existing medical conditions', 'Risk & history'),
      Y('cruise', 'Cruise included', 'Risk & history'),
      M('addons', 'Cover wanted', ['Medical expenses', 'Trip delay / cancellation', 'Baggage loss', 'Medical evacuation', 'Personal liability']),
    ],
    basis: () => 0,
    ind: (p) => [
      I(lv(p.age >= 75, p.age >= 65), `Oldest traveller ${p.age}`, 'Age limits are common'),
      I(lv(p.region.startsWith('USA'), p.region.startsWith('Europe')), `Destination: ${p.region}`, p.region.startsWith('USA') ? 'High medical cost area' : ''),
      I(p.preex === 'Yes' ? 'high' : 'ok', 'Pre-existing conditions', 'Declaration / medical letter'),
      I(p.adv === 'Yes' ? 'med' : 'ok', 'Adventure sports', 'Activities list'),
      I(p.days > 90 ? 'med' : 'ok', `${p.days} day trip`),
    ],
    docs: 'Passport copy, itinerary, pre-existing condition declaration.', age: (p) => p.age,
  }),

  'Home & Fire': mk({
    grp: 'General', offeredBy: 'general', fc: ['Home & Fire'], unit: '% of insured value / yr', base: 0.15, minp: 5000, icon: '🏠',
    spec: [
      N('building', 'Building value (Rs)', 0, 1000000000, 15000000, 500000),
      N('contents', 'Contents value (Rs)', 0, 500000000, 2000000, 250000),
      N('valuables', 'Jewellery / valuables (Rs)', 0, 100000000, 0, 100000),
      N('age', 'Building age (years)', 0, 100, 10),
      S('cons', 'Construction', ['Concrete / brick', 'Brick with timber roof', 'Timber / wattle', 'Mixed']),
      S('roof', 'Roof', ['Concrete slab', 'Tile', 'Asbestos / sheet', 'Thatch']),
      S('occup', 'Occupancy', ['Owner-occupied', 'Tenanted', 'Unoccupied > 30 days'], null, 'Risk & history'),
      Y('flood', 'Flood-prone area', 'Risk & history'),
      Y('losses', 'Loss or claim in last 5 years', 'Risk & history'),
      Y('mort', 'Mortgaged to a bank', 'Risk & history'),
      S('fire', 'Distance to fire station', ['Under 5 km', '5-15 km', 'Over 15 km'], null, 'Risk & history'),
      M('sec', 'Security in place', ['Burglar alarm', 'Security guard', 'CCTV', 'Fire extinguishers']),
      M('addons', 'Cover wanted', ['Fire', 'Flood', 'Burglary', 'Natural disasters', 'Riot / strike / terrorism', 'Business interruption']),
    ],
    basis: (p) => p.building + p.contents + p.valuables,
    ind: (p) => [
      I(lv(p.age > 40, p.age > 30), `Building ${p.age} years old`, p.age > 30 ? 'Survey / condition report' : ''),
      I(p.flood === 'Yes' ? 'high' : 'ok', 'Flood-prone', 'Flood history'),
      I(lv(p.cons.startsWith('Timber') || p.roof.startsWith('Thatch'), p.cons.startsWith('Mixed') || p.cons.startsWith('Brick with') || p.roof.startsWith('Asbestos')), `Construction: ${p.cons}, roof: ${p.roof}`),
      I(p.occup.startsWith('Unocc') ? 'high' : p.occup.startsWith('Tenant') ? 'med' : 'ok', p.occup, 'Occupancy details'),
      I(p.losses === 'Yes' ? 'high' : 'ok', 'Past losses', 'Loss details and repairs'),
      I(p.valuables > 2000000 ? 'high' : 'ok', 'High value valuables', 'Valuation certificate'),
      I(p.mort === 'Yes' ? 'info' : 'ok', 'Mortgaged', 'Bank interest to be noted'),
    ],
    docs: 'Title deed, valuation, photos of the property.',
  }),
};

const GROUPS = ['General', 'Life & Health'];
const CATS_BY_GROUP = Object.fromEntries(GROUPS.map((g) => [g, Object.keys(SPECS).filter((k) => SPECS[k].grp === g)]));

/** What the browser needs to render a form (functions are stripped). */
function publicSpecs() {
  return Object.fromEntries(
    Object.entries(SPECS).map(([name, s]) => [name, {
      name, grp: s.grp, icon: s.icon, unit: s.unit, mode: s.mode, docs: s.docs, spec: s.spec, base: s.base, minp: s.minp,
    }]),
  );
}

module.exports = { SPECS, CATS_BY_GROUP, GROUPS, publicSpecs, YEAR };
