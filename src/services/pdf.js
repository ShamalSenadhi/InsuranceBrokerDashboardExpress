'use strict';
const PDFDocument = require('pdfkit');
const crypto = require('crypto');
const { SPECS } = require('../data/specs');

const NAVY = '#0B1F3A'; const BLUE = '#2563EB'; const MUTED = '#64748B'; const LINE = '#E3E8F0';
const rs = (n) => { const v = Math.round(n) || 0; return `${v < 0 ? '-' : ''}Rs ${Math.abs(v).toLocaleString('en-LK')}`; };

function buildQuotePdf(result, entry, customer = '') {
  const doc = new PDFDocument({ size: 'A4', margin: 44, info: { Title: 'Indicative Quotation', Author: 'Broker Advisor Dashboard' } });
  const date = new Date();
  const ref = `QT-${date.toISOString().slice(0, 10).replace(/-/g, '')}-${crypto.createHash('sha1').update(`${result.category}${JSON.stringify(result.answers)}${entry.insurer}`).digest('hex').slice(0, 5).toUpperCase()}`;
  const W = doc.page.width - 88;

  doc.rect(0, 0, doc.page.width, 92).fill(NAVY);
  doc.fillColor('#fff').font('Helvetica-Bold').fontSize(20).text('Indicative Quotation', 44, 28);
  doc.font('Helvetica').fontSize(10).fillColor('#BFDBFE').text(`Ref ${ref}   |   ${date.toDateString()}`, 44, 56);
  doc.fillColor(NAVY).y = 112;

  const h = (t) => { doc.x = 44; doc.moveDown(0.8).font('Helvetica-Bold').fontSize(12).fillColor(BLUE).text(t, 44, doc.y, { width: W }).moveDown(0.3).fillColor('#0F172A').font('Helvetica').fontSize(9.5); };
  const row = (k, v) => {
    const y = doc.y;
    const hk = doc.heightOfString(k, { width: 190 });
    const hv = doc.heightOfString(String(v), { width: W - 196 });
    if (y + Math.max(hk, hv) > doc.page.height - 70) { doc.addPage(); doc.y = 44; }
    const top = doc.y;
    doc.fillColor(MUTED).text(k, 44, top, { width: 190 });
    doc.fillColor('#0F172A').text(String(v), 240, top, { width: W - 196 });
    const bottom = top + Math.max(hk, hv) + 3;
    doc.moveTo(44, bottom).lineTo(44 + W, bottom).strokeColor(LINE).lineWidth(0.5).stroke();
    doc.x = 44; doc.y = bottom + 4;
  };

  doc.font('Helvetica').fontSize(10).text(`Prepared for: ${customer || 'Customer'}     Insurer: ${entry.insurer}     Class: ${result.category}`);

  h('Customer details');
  const labels = Object.fromEntries(SPECS[result.category].spec.map((f) => [f.k, f.l]));
  Object.entries(result.answers).forEach(([k, v]) => { if (v !== '' && !(Array.isArray(v) && !v.length)) row(labels[k] || k, Array.isArray(v) ? v.join(', ') : v); });

  h(`General risk profile: ${result.profile.summary}`);
  doc.text(result.profile.needs.length ? `Likely requests: ${result.profile.needs.join('; ')}` : 'Nothing special beyond standard documents.');

  const A = entry.assessment;
  h('Published underwriting terms applied');
  row('Eligibility', A.status + (A.checks.length ? ` - ${A.checks.map((c) => c.text).join('; ')}` : ''));
  row('Excess', A.parts.length ? `${rs(A.excess)} (${A.parts.map(([a, b]) => `${a}: ${rs(b)}`).join('; ')})` : 'Not published / none found');
  row('Max no-claim bonus', A.ncbCap != null ? `${A.ncbCap}%` : 'Not published');
  row('Other published terms', A.notes.join('; ') || '-');
  row('Not published (ask insurer)', A.gaps.join(', ') || '-');

  const q = entry.premium;
  h('Premium');
  row(q.real ? 'Quoted premium' : 'Estimated base premium', rs(q.base));
  if (!q.real) { row('Risk loading', rs(q.loading)); row('No-claim discount', rs(q.ncb)); row(`Taxes / levies (${result.levy}%)`, rs(q.levies)); }
  doc.font('Helvetica-Bold'); row('TOTAL ANNUAL PREMIUM', rs(q.total)); doc.font('Helvetica');
  doc.x = 44; doc.fillColor(MUTED).fontSize(8.5).text(q.real ? 'Figure supplied from a real insurer quote.' : result.basisNote);
  if (A.sources.length) doc.moveDown(0.4).text(`Sources of terms: ${A.sources.slice(0, 4).join('  ')}`, { width: W });

  doc.x = 44; doc.moveDown(1).fontSize(8).fillColor(MUTED).text(
    'This is an indicative estimate from a prototype dashboard. It is NOT an offer, quotation or contract of insurance. The final premium, terms and acceptance are decided by the insurer after its own underwriting. Confirm everything with a licensed insurance broker.',
    { width: W },
  );
  doc.end();
  return { doc, ref };
}

module.exports = { buildQuotePdf };
