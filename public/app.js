/* Broker Advisor Dashboard - vanilla JS single-page app (no build step, CSP-safe: no inline scripts). */
(() => {
  'use strict';

  // ───────────────────────── helpers ─────────────────────────
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const rs = (n) => `Rs ${Math.round(Number(n) || 0).toLocaleString('en-LK')}`;

  /** Tiny hyperscript: h('div', {class:'x', onclick: fn, html: '<b>trusted</b>'}, 'text', childNode, [..]) */
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === false || v == null) continue;
      if (k === 'class') el.className = v;
      else if (k === 'html') el.innerHTML = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'value') el.value = v;
      else if (v === true) el.setAttribute(k, '');
      else el.setAttribute(k, v);
    }
    const add = (c) => {
      if (c == null || c === false) return;
      if (Array.isArray(c)) c.forEach(add);
      else el.append(c.nodeType ? c : document.createTextNode(String(c)));
    };
    kids.forEach(add);
    return el;
  }

  async function api(path, body) {
    const res = await fetch(`/api${path}`, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : undefined);
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      throw new Error(j.error || `Request failed (${res.status})`);
    }
    return res;
  }
  const getJson = async (path, body) => (await api(path, body)).json();
  const cache = {};
  const load = (key, path) => (cache[key] ||= getJson(path).catch((e) => { delete cache[key]; throw e; }));

  let toastTimer;
  function toast(msg) {
    const t = $('#toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 3200);
  }

  const short = (n) => n.replace(/\s*\((?:General and Life|General|Life)\)/i, '');
  const COLORS = ['#2563EB', '#0EA5A4', '#F59E0B', '#8B5CF6', '#EF4444', '#10B981', '#EC4899'];
  const hue = (s) => { let x = 0; for (const c of s) x = (x * 31 + c.charCodeAt(0)) >>> 0; return COLORS[x % COLORS.length]; };
  const initials = (n) => n.replace(/\(.*?\)/g, '').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };
  const typeChip = (t) => (t === 'life' ? h('span', { class: 'chip t' }, 'Life') : t === 'general' ? h('span', { class: 'chip' }, 'General') : h('span', { class: 'chip v' }, 'General + Life'));

  // ───────────────────────── charts (hand-rolled SVG, zero dependencies) ─────────────────────────
  function donut(data, size = 168, thick = 26) {
    const total = data.reduce((s, d) => s + d.value, 0) || 1;
    const r = (size - thick) / 2; const C = 2 * Math.PI * r; let acc = 0;
    const arcs = data.map((d) => {
      const len = (d.value / total) * C;
      const el = `<circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${d.color}" stroke-width="${thick}" stroke-dasharray="${len} ${C - len}" stroke-dashoffset="${-acc}" transform="rotate(-90 ${size / 2} ${size / 2})"><title>${esc(d.label)}: ${d.value}</title></circle>`;
      acc += len; return el;
    }).join('');
    return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" role="img" aria-label="Donut chart"><circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="var(--soft)" stroke-width="${thick}"/>${arcs}<text x="50%" y="48%" text-anchor="middle" font-size="30" font-weight="700" fill="var(--text)">${total}</text><text x="50%" y="62%" text-anchor="middle" font-size="12" fill="var(--muted)">insurers</text></svg>`;
  }

  function gauge(score, color) {
    const R = 80; const cx = 100; const cy = 100; const arc = Math.PI * R; const len = (Math.min(100, score) / 100) * arc;
    const d = `M ${cx - R} ${cy} A ${R} ${R} 0 0 1 ${cx + R} ${cy}`;
    return `<svg viewBox="0 0 200 118" width="210" role="img" aria-label="Risk score ${score} out of 100"><path d="${d}" fill="none" stroke="var(--soft)" stroke-width="16" stroke-linecap="round"/><path d="${d}" fill="none" stroke="${color}" stroke-width="16" stroke-linecap="round" stroke-dasharray="${len} ${arc}"/><text x="100" y="92" text-anchor="middle" font-size="34" font-weight="700" fill="var(--text)">${score}</text><text x="100" y="110" text-anchor="middle" font-size="11" fill="var(--muted)">risk score / 100</text></svg>`;
  }

  /** Horizontal bar rows; series = [{label, value, color}] stacked per row via parts */
  function bars(rows, max) {
    const m = max || Math.max(1, ...rows.map((r) => r.parts.reduce((s, p) => s + p.value, 0)));
    const wrap = h('div', { class: 'bars' });
    rows.forEach((r) => {
      const track = h('div', { class: 'track' });
      const fills = r.parts.map((p) => { const i = h('i', { style: `width:0;background:${p.color}`, title: `${p.name}: ${p.value}` }); i._w = (p.value / m) * 100; return i; });
      fills.forEach((i) => track.append(i));
      wrap.append(h('div', { class: 'bar-row' }, h('span', { class: 'lb', title: r.label }, r.label), track, h('b', null, r.total ?? r.parts.reduce((s, p) => s + p.value, 0))));
      requestAnimationFrame(() => setTimeout(() => fills.forEach((i) => { i.style.width = `${i._w}%`; }), 30));
    });
    return wrap;
  }

  // ───────────────────────── safe markdown-lite for chat ─────────────────────────
  function md(src) {
    const inline = (t) => t
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[^*])\*(?!\s)(.+?)\*(?!\*)/g, '$1<em>$2</em>')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
    const lines = esc(src).split('\n'); const out = []; let i = 0;
    while (i < lines.length) {
      const ln = lines[i];
      if (ln.trim().startsWith('|')) {
        const blk = []; while (i < lines.length && lines[i].trim().startsWith('|')) blk.push(lines[i++]);
        const rows = blk.map((l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim())).filter((r) => !r.every((c) => /^:?-{2,}:?$/.test(c)));
        const [head, ...body] = rows;
        out.push(`<table><thead><tr>${head.map((c) => `<th>${inline(c)}</th>`).join('')}</tr></thead><tbody>${body.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`);
      } else if (/^\s*[-*•] /.test(ln)) {
        const items = []; while (i < lines.length && /^\s*[-*•] /.test(lines[i])) items.push(lines[i++].replace(/^\s*[-*•] /, ''));
        out.push(`<ul>${items.map((t) => `<li>${inline(t)}</li>`).join('')}</ul>`);
      } else { if (ln.trim()) out.push(`<p>${inline(ln)}</p>`); i++; }
    }
    return out.join('');
  }

  // ───────────────────────── shell: nav, theme, status ─────────────────────────
  const ICONS = {
    overview: '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
    advisor: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/><path d="M8.5 11h7M8.5 14h4"/>',
    quote: '<rect x="5" y="3" width="14" height="18" rx="2.5"/><path d="M8.5 7.5h7M8.5 12h2M13.5 12h2M8.5 16h2M13.5 16h2"/>',
    insurers: '<path d="M4 21V8l8-5 8 5v13"/><path d="M9 21v-6h6v6M8.5 10.5h.01M12 10.5h.01M15.5 10.5h.01"/>',
    terms: '<path d="M12 3l8 3v5c0 5-3.4 8.6-8 10-4.6-1.4-8-5-8-10V6l8-3z"/><path d="M9 12l2 2 4-4"/>',
    about: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.8h.01"/>',
  };
  const ROUTES = [
    { id: 'overview', label: 'Overview', title: 'Overview', sub: 'Market snapshot and data coverage', render: pageOverview },
    { id: 'advisor', label: 'AI Advisor', title: 'AI Broker Advisor', sub: 'Describe what you need - get a best pick, comparison and sources', render: pageAdvisor },
    { id: 'quote', label: 'Quote Studio', title: 'Underwrite & Quote', sub: "Every check uses each insurer's own published terms", render: pageQuote },
    { id: 'insurers', label: 'Insurers', title: 'Insurer Directory', sub: 'Licensed insurers in Sri Lanka', render: pageInsurers },
    { id: 'terms', label: 'Policy Terms', title: 'Underwriting Terms Explorer', sub: 'Facts with their source documents', render: pageTerms },
    { id: 'about', label: 'About', title: 'About this dashboard', sub: 'Method, limits and deployment', render: pageAbout },
  ];

  function buildNav() {
    const nav = $('#nav');
    ROUTES.forEach((r) => nav.append(h('a', { href: `#/${r.id}`, 'data-id': r.id, html: `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[r.id]}</svg><span>${esc(r.label)}</span>` })));
  }

  async function route() {
    const [, id = 'overview', param] = location.hash.split('/');
    const r = ROUTES.find((x) => x.id === id) || ROUTES[0];
    document.body.classList.remove('nav-open');
    document.querySelectorAll('#nav a').forEach((a) => a.classList.toggle('on', a.dataset.id === r.id));
    $('#title').textContent = r.title; $('#subtitle').textContent = r.sub; document.title = `${r.title} · Broker Advisor`;
    const view = $('#view'); view.replaceChildren(h('div', { class: 'card' }, h('div', { class: 'skeleton', style: 'width:40%;margin-bottom:12px' }), h('div', { class: 'skeleton' })));
    try { const node = await r.render(param ? decodeURIComponent(param) : null); view.replaceChildren(node); } catch (e) {
      view.replaceChildren(h('div', { class: 'card note bad' }, h('b', null, 'Could not load this page. '), e.message));
    }
    window.scrollTo({ top: 0 }); view.focus({ preventScroll: true });
  }

  async function initStatus() {
    try {
      const j = await load('health', '/health'); const el = $('#status');
      el.replaceChildren(h('span', { class: `dot${j.model ? '' : ' off'}` }), h('span', null, j.model ? `AI: ${j.model}` : 'Retrieval mode · no AI'));
    } catch { $('#status').replaceChildren(h('span', { class: 'dot off' }), h('span', null, 'API offline')); }
  }

  // ───────────────────────── page: overview ─────────────────────────
  async function pageOverview() {
    const o = await load('overview', '/overview'); const k = o.kpis;
    const kpi = (ic, bg, val, lab) => h('div', { class: 'card kpi' }, h('div', { class: 'ic', style: `background:${bg}` }, ic), h('div', null, h('b', null, val), h('span', null, lab)));
    const types = [{ label: 'General', value: o.byType.general, color: '#2563EB' }, { label: 'Life', value: o.byType.life, color: '#0EA5A4' }, { label: 'General + Life', value: o.byType['general+life'], color: '#8B5CF6' }];

    const factsCard = h('div', { class: 'card' }, h('h3', null, 'Underwriting facts per insurer'), h('p', { class: 'sub' }, 'Each fact cites a policy document, IPID or brochure.'));
    if (o.perInsurer.length) {
      factsCard.append(bars(o.perInsurer.map((x) => ({ label: short(x.insurer), parts: [{ name: 'Verified', value: x.verified, color: '#10B981' }, { name: 'Auto-extracted', value: x.auto, color: '#F59E0B' }] }))));
      factsCard.append(h('div', { class: 'legend' }, h('span', { html: '<i style="background:#10B981"></i>Verified from source' }), h('span', { html: '<i style="background:#F59E0B"></i>Auto-extracted (verify)' })));
    } else factsCard.append(h('div', { class: 'empty' }, 'No facts loaded yet.'));

    const ncbCard = h('div', { class: 'card' }, h('h3', null, 'Maximum no-claim bonus'), h('p', { class: 'sub' }, 'As published by each insurer, by class.'));
    if (o.ncb.length) {
      ncbCard.append(bars(o.ncb.map((x) => ({ label: short(x.insurer), total: [x.motor && `Motor ${x.motor}%`, x.health && `Health ${x.health}%`].filter(Boolean).join(' · '), parts: [{ name: 'Motor %', value: x.motor || 0, color: '#2563EB' }, { name: 'Health %', value: x.health || 0, color: '#0EA5A4' }] })), 100));
      ncbCard.append(h('div', { class: 'legend' }, h('span', { html: '<i style="background:#2563EB"></i>Motor' }), h('span', { html: '<i style="background:#0EA5A4"></i>Health' })));
    } else ncbCard.append(h('div', { class: 'empty' }, 'No data.'));

    return h('div', { class: 'stack' },
      h('div', { class: 'hero' },
        h('h2', null, 'Advice you can trace back to a source.'),
        h('p', null, "Ask the AI advisor, run an underwriting check against each insurer's own published terms, and export an indicative quotation - without a made-up number in sight."),
        h('div', { class: 'pill-row' }, h('a', { class: 'btn primary', href: '#/advisor' }, '💬 Ask the advisor'), h('a', { class: 'btn', href: '#/quote' }, '🧮 Open Quote Studio'), h('a', { class: 'btn', href: '#/terms' }, '🔍 Browse policy terms'))),
      h('div', { class: 'grid g4' },
        kpi('🏢', 'rgba(37,99,235,.12)', k.insurers, 'Insurers listed'),
        kpi('✅', 'rgba(16,185,129,.14)', k.verified, 'Verified policy facts'),
        kpi('🧮', 'rgba(139,92,246,.14)', k.classes, 'Classes you can underwrite'),
        kpi('📊', 'rgba(245,158,11,.16)', `${k.coverage}%`, 'Insurers with published terms')),
      h('div', { class: 'grid g-main' },
        factsCard,
        h('div', { class: 'card' }, h('h3', null, 'Market mix'), h('p', { class: 'sub' }, 'Insurers by licence type'), h('div', { class: 'donut-wrap' }, h('div', { html: donut(types) }), h('div', { class: 'legend', style: 'flex-direction:column;gap:9px;margin:0' }, types.map((t) => h('span', { html: `<i style="background:${t.color}"></i>${esc(t.label)} · <b>${t.value}</b>` })))))),
      h('div', { class: 'grid g-main' },
        ncbCard,
        h('div', { class: 'card' }, h('h3', null, 'How it works'), h('p', { class: 'sub' }, 'Three steps from enquiry to quotation'),
          h('ul', { class: 'steps' },
            h('li', null, h('b', null, 'Advise'), 'The AI advisor suggests a best pick and shows its sources.'),
            h('li', null, h('b', null, 'Underwrite'), "Quote Studio applies each insurer's published limits, excess and loadings."),
            h('li', null, h('b', null, 'Quote'), 'Enter real insurer quotes, compare, and download a PDF.')))),
      k.coverage < 50 && h('div', { class: 'note' }, h('b', null, 'Data coverage is still thin. '), `Only ${k.coverage}% of insurers have published terms loaded. Add more rows to src/data/facts.json (every row needs a source URL) - the dashboard picks them up automatically.`));
  }

  // ───────────────────────── page: AI advisor ─────────────────────────
  const GREETING = { role: 'assistant', local: true, content: 'Hello! Tell me what you would like to insure (vehicle, health, life, travel, property or business) and a little about your situation, and I will suggest suitable products.' };
  const chat = { msgs: [GREETING], busy: false, meta: null };
  try { const s = JSON.parse(sessionStorage.getItem('chat') || 'null'); if (s?.msgs?.length) { chat.msgs = s.msgs; chat.meta = s.meta; } } catch { /* ignore */ }
  const saveChat = () => { try { sessionStorage.setItem('chat', JSON.stringify({ msgs: chat.msgs.slice(-30), meta: chat.meta })); } catch { /* ignore */ } };

  async function pageAdvisor() {
    const health = await load('health', '/health');
    const list = h('div', { class: 'msgs', 'aria-live': 'polite' });
    const side = h('div', { class: 'stack' });
    const ta = h('textarea', { rows: 1, placeholder: 'e.g. I want comprehensive cover for a 2019 Toyota Aqua, driver is 34…', maxlength: 800, 'aria-label': 'Message' });
    const send = h('button', { class: 'btn primary', onclick: () => submit() }, 'Send ➤');
    const sug = h('div', { class: 'suggest' });

    const bubble = (m) => h('div', { class: `msg ${m.role === 'user' ? 'me' : 'bot'}`, html: m.role === 'user' ? `<p>${esc(m.content)}</p>` : md(m.content) });
    const paintSide = () => {
      side.replaceChildren();
      const m = chat.meta;
      if (m?.bestInsurer) side.append(h('div', { class: 'card pick' }, h('span', { class: 'chip g' }, '🏆 Best pick'), h('h3', { style: 'margin-top:10px' }, m.bestInsurer.name), h('p', { class: 'sub' }, `${m.bestInsurer.type.replace('+', ' + ')} insurer · ${host(m.bestInsurer.url)}`), h('div', { class: 'pill-row' }, h('a', { class: 'btn sm', href: m.bestInsurer.url, target: '_blank', rel: 'noopener noreferrer' }, 'Visit site ↗'), h('a', { class: 'btn sm', href: `#/terms/${encodeURIComponent(m.bestInsurer.name)}` }, 'Published terms'))));
      side.append(h('div', { class: 'card' }, h('h3', null, 'Sources'), h('p', { class: 'sub' }, m ? `${m.mode === 'ai' ? `Answer by ${m.model}` : 'Retrieval-only (no AI model reachable)'} · ${m.retrieval === 'hybrid' ? 'semantic + keyword search' : 'keyword search'}` : 'Shown after each answer'),
        m?.sources?.length ? m.sources.map((s) => h('div', { class: 'src' }, h('span', { class: 'n' }, s.n), h('div', null, h('b', null, s.insurer), h('div', { class: 'muted small' }, s.kind), s.source && h('a', { class: 'small', href: s.source, target: '_blank', rel: 'noopener noreferrer' }, host(s.source))))) : h('div', { class: 'muted small' }, 'No sources yet.')));
      side.append(h('div', { class: `note ${health.provider && health.provider !== 'pool' ? 'info' : ''}` }, !health.model ? 'No AI provider is reachable, so answers are retrieval only. Add ANTHROPIC_API_KEY, GROQ_API_KEY or GOOGLE_API_KEY in Vercel → Settings → Environment Variables.' : health.provider === 'pool' ? 'Using the keyless free pool: fine for demos, but rate-limited and variable. Add an API key (or OLLAMA_HOST) for reliable answers.' : 'The advisor only uses the sources shown here and will say "not stated - broker to confirm" instead of guessing.'));
    };
    const paintMsgs = () => { list.replaceChildren(...chat.msgs.map(bubble)); sug.hidden = chat.msgs.length > 1; list.scrollTop = list.scrollHeight; };

    async function submit(text) {
      const q = (text ?? ta.value).trim(); if (!q || chat.busy) return;
      ta.value = ''; ta.style.height = 'auto'; chat.msgs.push({ role: 'user', content: q }); chat.busy = true; send.disabled = true; paintMsgs();
      const typing = h('div', { class: 'msg bot typing', html: '<span></span><span></span><span></span>' }); list.append(typing); list.scrollTop = list.scrollHeight;
      try {
        const j = await getJson('/chat', { messages: chat.msgs.filter((m) => !m.local).slice(-8).map(({ role, content }) => ({ role, content })) });
        chat.msgs.push({ role: 'assistant', content: j.reply }); chat.meta = { sources: j.sources, bestInsurer: j.bestInsurer, mode: j.mode, model: j.model };
      } catch (e) { chat.msgs.push({ role: 'assistant', local: true, content: `Sorry - ${e.message}` }); }
      chat.busy = false; send.disabled = false; saveChat(); paintMsgs(); paintSide(); ta.focus();
    }

    ['Comprehensive motor cover for a 2018 Toyota Aqua', 'Family health insurance for 4 with outpatient', 'Term life cover, age 32, Rs 5m, non-smoker', 'Travel insurance to Europe for 10 days'].forEach((t) => sug.append(h('button', { class: 'pill', onclick: () => submit(t) }, t)));
    ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); } });
    ta.addEventListener('input', () => { ta.style.height = 'auto'; ta.style.height = `${Math.min(ta.scrollHeight, 130)}px`; });
    paintMsgs(); paintSide();

    return h('div', { class: 'chat-layout' },
      h('div', { class: 'card chat' },
        h('div', { class: 'chat-head' }, h('b', null, '💬 Insurance Broker Chatbot'), h('button', { class: 'btn sm ghost', onclick: () => { chat.msgs = [GREETING]; chat.meta = null; saveChat(); paintMsgs(); paintSide(); } }, 'Clear')),
        list, sug, h('div', { class: 'composer' }, ta, send)),
      side);
  }

  // ───────────────────────── page: quote studio ─────────────────────────
  const Q = { cat: null, group: 'General', answers: {}, tab: null, levy: 0, name: '', quotes: {}, result: null, busy: false };

  const defaultsFor = (spec) => Object.fromEntries(spec.spec.map((f) => [f.k, Array.isArray(f.d) ? [...f.d] : f.d]));

  async function pageQuote() {
    const { groups, specs } = await load('specs', '/specs');
    if (!Q.cat) { Q.cat = groups[Q.group][0]; Q.answers = defaultsFor(specs[Q.cat]); }
    const root = h('div', { class: 'stack' }); const resultsBox = h('div', { class: 'stack' });

    const pick = (cat) => { Q.cat = cat; Q.group = specs[cat].grp; Q.answers = defaultsFor(specs[cat]); Q.tab = null; Q.result = null; Q.quotes = {}; paint(); };

    async function run(keepScroll) {
      if (Q.busy) return; Q.busy = true; const y = window.scrollY;
      try {
        Q.result = await getJson('/quote', { category: Q.cat, answers: Q.answers, levy: Q.levy, quotes: Q.quotes });
        paintResults(); if (keepScroll) window.scrollTo({ top: y }); else resultsBox.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } catch (e) { toast(e.message); } finally { Q.busy = false; }
    }

    function control(f) {
      const set = (v) => { Q.answers[f.k] = v; };
      if (f.t === 'n') return h('input', { type: 'number', min: f.lo, max: f.hi, step: f.step, value: Q.answers[f.k], onchange: (e) => set(e.target.value === '' ? f.d : Number(e.target.value)) });
      if (f.t === 's') return h('select', { onchange: (e) => set(e.target.value) }, f.o.map((o) => h('option', { value: o, selected: o === Q.answers[f.k] }, o)));
      if (f.t === 'm') {
        return h('div', { class: 'multi' }, f.o.map((o) => {
          const b = h('button', { type: 'button', class: Q.answers[f.k].includes(o) ? 'on' : '', 'aria-pressed': String(Q.answers[f.k].includes(o)), onclick: () => {
            const cur = Q.answers[f.k]; Q.answers[f.k] = cur.includes(o) ? cur.filter((x) => x !== o) : [...cur, o];
            b.classList.toggle('on'); b.setAttribute('aria-pressed', String(Q.answers[f.k].includes(o)));
          } }, o); return b;
        }));
      }
      return h('input', { type: 'text', maxlength: 80, value: Q.answers[f.k] || '', oninput: (e) => set(e.target.value) });
    }

    function paintForm(box) {
      const spec = specs[Q.cat]; const tabs = [...new Set(spec.spec.map((f) => f.g))]; if (!tabs.includes(Q.tab)) Q.tab = tabs[0];
      const body = h('div', { class: 'form-grid' });
      spec.spec.filter((f) => f.g === Q.tab).forEach((f) => body.append(h('div', { class: f.t === 'm' ? 'full' : '' }, h('label', { class: 'f' }, f.l), control(f))));
      box.replaceChildren(
        h('h3', null, `${spec.icon} ${Q.cat}`), h('p', { class: 'sub' }, 'Answer what you can - extra detail sharpens the underwriting view. Details stay in your browser session and are never sent to an AI model.'),
        tabs.length > 1 && h('div', { class: 'tabs', role: 'tablist' }, tabs.map((t) => h('button', { class: `tab${t === Q.tab ? ' on' : ''}`, role: 'tab', onclick: () => { Q.tab = t; paintForm(box); } }, t))),
        body,
        h('div', { class: 'form-grid', style: 'margin-top:18px' },
          h('div', null, h('label', { class: 'f' }, 'Taxes / levies on estimated premiums (%) - enter the actual rate'), h('input', { type: 'number', min: 0, max: 50, step: 0.5, value: Q.levy, onchange: (e) => { Q.levy = Number(e.target.value) || 0; } })),
          h('div', null, h('label', { class: 'f' }, 'Customer name (optional, for the quotation)'), h('input', { type: 'text', maxlength: 80, value: Q.name, oninput: (e) => { Q.name = e.target.value; } }))),
        h('div', { style: 'margin-top:18px;display:flex;gap:10px;flex-wrap:wrap' }, h('button', { class: 'btn primary', onclick: () => run(false) }, '⚖️ Assess risk and apply every insurer\'s terms'), h('button', { class: 'btn ghost', onclick: () => pick(Q.cat) }, 'Reset form')));
    }

    function paint() {
      const formBox = h('div', { class: 'card' });
      root.replaceChildren(
        h('div', { class: 'card' }, h('h3', null, '1 · Class of business'),
          h('div', { class: 'pill-row', style: 'margin:10px 0 14px' }, Object.keys(groups).map((g) => h('button', { class: `pill${g === Q.group ? ' on' : ''}`, onclick: () => pick(groups[g][0]) }, g))),
          h('div', { class: 'cat-grid' }, groups[Q.group].map((c) => h('button', { class: `cat${c === Q.cat ? ' on' : ''}`, onclick: () => pick(c) }, h('span', null, specs[c].icon), c)))),
        formBox, resultsBox);
      paintForm(formBox); resultsBox.replaceChildren(); if (Q.result) paintResults();
    }

    function paintResults() {
      const R = Q.result; const spec = specs[R.category]; const P = R.profile;
      const col = { High: '#EF4444', Elevated: '#F59E0B', Standard: '#10B981' }[P.band]; const ic = { high: '🔴', med: '🟠', ok: '🟢', info: '🔵' }; const cl = { high: 'r', med: 'o', ok: 'g', info: '' };
      const real = R.results.filter((x) => x.premium.real && x.assessment.status !== 'Outside published limits');
      const lowest = R.anyRealQuote && real.length ? real.reduce((a, b) => (b.premium.total < a.premium.total ? b : a)).insurer : null;
      const statusChip = (s) => h('span', { class: `chip ${s.startsWith('Within') ? 'g' : s.startsWith('Outside') ? 'r' : 'o'}` }, s);

      const risk = h('div', { class: 'card' }, h('h3', null, '3 · Risk profile'), h('p', { class: 'sub' }, 'General indicators from common proposal-form questions - not any insurer\'s rules, and they do not change premiums.'),
        h('div', { class: 'risk' }, h('div', { class: 'gauge' }, h('div', { html: gauge(P.score, col) }), h('b', { style: `color:${col}` }, P.summary)),
          h('div', null, h('div', { class: 'pill-row' }, P.indicators.map((i) => h('span', { class: `chip ${cl[i.level]}` }, `${ic[i.level]} ${i.text}`))),
            h('details', { class: 'more', open: P.needs.length > 0, style: 'margin-top:14px' }, h('summary', null, 'Information and documents the underwriter is likely to ask for'),
              h('ul', null, (P.needs.length ? P.needs : ['Nothing special beyond the standard documents.']).map((n) => h('li', null, n)), h('li', null, h('b', null, 'Standard documents: '), spec.docs))))));

      const rows = R.results.map((x) => {
        const A = x.assessment; const q = x.premium;
        return h('tr', { class: x.insurer === lowest ? 'best' : '' },
          h('td', null, h('b', null, x.insurer), h('div', { style: 'margin-top:4px' }, typeChip(x.type), ' ', h('a', { class: 'small', href: x.url, target: '_blank', rel: 'noopener noreferrer' }, host(x.url))), x.insurer === lowest && h('div', { style: 'margin-top:6px' }, h('span', { class: 'chip g' }, '★ Lowest real quote'))),
          h('td', null, statusChip(A.status), (A.checks.length > 0 || A.notes.length > 0) && h('details', { class: 'more', style: 'margin-top:6px' }, h('summary', null, 'Details'), h('ul', null, A.checks.map((c) => h('li', null, `${c.pass ? '✓' : '✗'} ${c.text}`)), A.notes.map((n) => h('li', null, n))))),
          h('td', null, !A.excessApplies ? h('span', { class: 'muted' }, '—') : A.parts.length ? [h('b', null, rs(A.excess)), h('details', { class: 'more' }, h('summary', null, 'Why'), h('ul', null, A.parts.map(([a, b]) => h('li', null, `${a}: ${rs(b)}`))))] : h('span', { class: 'muted' }, A.excessPublished ? 'None applies under published schedule' : 'Not published')),
          h('td', null, A.ncbCap != null ? `${A.ncbCap}%` : h('span', { class: 'muted' }, '—')),
          h('td', null, h('div', { class: 'money' }, rs(q.total)), h('span', { class: `chip ${q.real ? 'g' : 'o'}`, style: 'margin-top:4px' }, q.real ? 'Real quote' : 'Placeholder'), !q.real && q.minApplied && h('div', { class: 'muted small' }, 'minimum premium applied')),
          h('td', null, h('input', { type: 'number', min: 0, step: 1000, placeholder: 'Rs / yr', 'aria-label': `Real quote for ${x.insurer}`, value: Q.quotes[x.insurer] || '', onchange: (e) => { const v = Number(e.target.value); if (v > 0) Q.quotes[x.insurer] = v; else delete Q.quotes[x.insurer]; run(true); } })),
          h('td', null, A.gaps.length ? h('details', { class: 'more' }, h('summary', null, `${A.gaps.length} not published`), h('ul', null, A.gaps.map((g) => h('li', null, g)))) : h('span', { class: 'chip g' }, 'None')),
          h('td', null, h('button', { class: 'btn sm', onclick: (e) => pdf(x.insurer, e.currentTarget) }, '⬇ PDF')));
      });

      resultsBox.replaceChildren(risk,
        h('div', { class: 'card' }, h('h3', null, `4 · ${R.results.length} insurers that can write ${R.category}`),
          h('p', { class: 'sub' }, 'Terms come from each insurer\'s own documents. "Not published" means not found - ask the insurer. Type a real quote in the "Real quote" column to replace the placeholder.'),
          h('div', { class: `note ${R.anyRealQuote ? 'info' : ''}`, style: 'margin-bottom:14px' }, R.basisNote),
          h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['Insurer', 'Eligibility', 'Excess', 'Max NCB', 'Annual premium', 'Real quote (Rs)', 'Gaps', ''].map((t) => h('th', null, t)))), h('tbody', null, rows)))));
    }

    async function pdf(insurer, btn) {
      btn.disabled = true;
      try {
        const res = await api('/quote/pdf', { category: Q.cat, answers: Q.answers, levy: Q.levy, quotes: Q.quotes, insurer, name: Q.name });
        const url = URL.createObjectURL(await res.blob()); const a = h('a', { href: url, download: `quotation-${insurer.split(' ')[0].toLowerCase()}.pdf` }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 5000);
        toast('Quotation downloaded');
      } catch (e) { toast(e.message); } finally { btn.disabled = false; }
    }

    paint(); return root;
  }

  // ───────────────────────── page: insurers ─────────────────────────
  async function pageInsurers() {
    const all = await load('insurers', '/insurers'); const S = { q: '', type: 'all', sort: 'name' };
    const grid = h('div', { class: 'ins-grid' }); const count = h('span', { class: 'muted small' });
    function paint() {
      const q = S.q.toLowerCase();
      const rows = all.filter((i) => (S.type === 'all' || (S.type === 'general+life' ? i.type === S.type : i.type.includes(S.type))) && (!q || i.name.toLowerCase().includes(q) || i.url.toLowerCase().includes(q)))
        .sort((a, b) => (S.sort === 'facts' ? b.facts - a.facts || a.name.localeCompare(b.name) : a.name.localeCompare(b.name)));
      count.textContent = `${rows.length} of ${all.length}`;
      grid.replaceChildren(...(rows.length ? rows.map((i) => h('div', { class: 'card ins' },
        h('div', { class: 'row' }, h('div', { class: 'av', style: `background:${hue(i.name)}` }, initials(i.name)), h('div', null, h('h4', null, i.name), h('div', { class: 'muted small' }, host(i.url)))),
        h('div', null, typeChip(i.type), ' ', h('span', { class: `chip ${i.facts ? 'g' : ''}` }, i.facts ? `${i.facts} published terms` : 'No terms loaded')),
        h('div', { class: 'foot' }, h('a', { href: i.url, target: '_blank', rel: 'noopener noreferrer' }, 'Visit site ↗'), h('a', { href: `#/terms/${encodeURIComponent(i.name)}` }, 'View terms →')))) : [h('div', { class: 'empty card' }, 'No insurers match.')]));
    }
    const types = [['all', 'All'], ['general', 'General'], ['life', 'Life'], ['general+life', 'General + Life']];
    const pills = h('div', { class: 'pill-row' }, types.map(([v, l]) => h('button', { class: `pill${v === 'all' ? ' on' : ''}`, onclick: (e) => { S.type = v; [...pills.children].forEach((b) => b.classList.toggle('on', b === e.currentTarget)); paint(); } }, l)));
    paint();
    return h('div', null,
      h('div', { class: 'toolbar' }, h('input', { class: 'grow', type: 'search', placeholder: 'Search insurers…', 'aria-label': 'Search insurers', oninput: (e) => { S.q = e.target.value; paint(); } }), pills,
        h('select', { style: 'width:auto', 'aria-label': 'Sort', onchange: (e) => { S.sort = e.target.value; paint(); } }, h('option', { value: 'name' }, 'Sort: name'), h('option', { value: 'facts' }, 'Sort: most terms')), count), grid);
  }

  // ───────────────────────── page: terms explorer ─────────────────────────
  function fmtVal(f) {
    const v = f.value; const t = f.topic;
    if (t === 'excess_by_vehicle_age') return v.map(([a, b]) => `${a}+ yrs: ${rs(b)}`).join(' · ');
    if (t === 'loading_over_age') return `age ${v[0]}+ → +${v[1]}% loading`;
    if (/_pct$/.test(t) || t === 'copay_pct') return `${v}%`;
    if (/excess|limit|premium|assured|above/.test(t)) return rs(v);
    if (/age$/.test(t) || /_age_/.test(t)) return `${v} yrs`;
    return typeof v === 'object' ? JSON.stringify(v) : String(v);
  }

  async function pageTerms(preselect) {
    const [facts, ins] = await Promise.all([load('facts', '/facts'), load('insurers', '/insurers')]);
    const S = { insurer: preselect || '', cat: '', origin: '', q: '' }; const tbody = h('tbody'); const count = h('span', { class: 'muted small' });
    function paint() {
      const q = S.q.toLowerCase();
      const rows = facts.filter((f) => (!S.insurer || f.insurer === S.insurer) && (!S.cat || f.category === S.cat) && (!S.origin || f.origin === S.origin) && (!q || `${f.insurer} ${f.label} ${f.snippet}`.toLowerCase().includes(q)));
      count.textContent = `${rows.length} of ${facts.length} facts`;
      tbody.replaceChildren(...(rows.length ? rows.map((f) => h('tr', null,
        h('td', null, h('b', null, f.insurer)), h('td', null, h('span', { class: 'chip' }, f.category)), h('td', null, f.label), h('td', { class: 'money' }, fmtVal(f)),
        h('td', null, h('span', { class: `chip ${f.origin.startsWith('Verified') ? 'g' : 'o'}` }, f.origin)), h('td', { class: 'small muted' }, f.snippet),
        h('td', null, f.source ? h('a', { href: f.source, target: '_blank', rel: 'noopener noreferrer' }, 'open ↗') : '—'))) : [h('tr', null, h('td', { colspan: 7, class: 'empty' }, 'No facts match these filters.'))]));
    }
    const sel = (label, key, opts) => h('div', { style: 'min-width:190px;flex:1' }, h('label', { class: 'f' }, label), h('select', { onchange: (e) => { S[key] = e.target.value; paint(); } }, h('option', { value: '' }, 'All'), opts.map((o) => h('option', { value: o, selected: o === S[key] }, o))));
    paint();
    return h('div', { class: 'stack' },
      h('div', { class: 'card' }, h('div', { class: 'toolbar', style: 'margin:0' },
        sel('Insurer', 'insurer', [...new Set(facts.map((f) => f.insurer))].sort()), sel('Class', 'cat', [...new Set(facts.map((f) => f.category))].sort()), sel('Status', 'origin', [...new Set(facts.map((f) => f.origin))]),
        h('div', { style: 'min-width:220px;flex:1' }, h('label', { class: 'f' }, 'Search'), h('input', { type: 'search', placeholder: 'excess, NCB, loading…', oninput: (e) => { S.q = e.target.value; paint(); } })))),
      h('div', { class: 'card' }, h('div', { style: 'display:flex;justify-content:space-between;align-items:center;margin-bottom:10px' }, h('h3', null, 'Underwriting facts'), count),
        h('div', { class: 'tbl-wrap' }, h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['Insurer', 'Class', 'Term', 'Value', 'Status', 'Evidence', 'Source'].map((t) => h('th', null, t)))), tbody))),
      h('div', { class: 'note' }, h('b', null, `${ins.length - new Set(facts.map((f) => f.insurer)).size} of ${ins.length} insurers`, ' have no terms loaded yet. '), '"Verified" rows were checked by hand against the insurer\'s document; "Auto-extracted" rows come from pattern matching - open the source before relying on them.'));
  }

  // ───────────────────────── page: about ─────────────────────────
  async function pageAbout() {
    const hl = await load('health', '/health');
    return h('div', { class: 'grid g2' },
      h('div', { class: 'card' }, h('h3', null, 'What this is'), h('p', null, 'A broker-facing dashboard that keeps three things apart: what insurers actually publish (verified terms), what a customer has told you (the proposal), and what is merely an assumption (placeholder premiums).'),
        h('ul', { class: 'steps' }, h('li', null, h('b', null, 'Published terms'), 'Hand-verified facts with a source link each. Missing = "not published - ask the insurer".'), h('li', null, h('b', null, 'Risk indicators'), 'General proposal-form red flags. They prepare the case; they are not any insurer\'s rules.'), h('li', null, h('b', null, 'Premiums'), 'Real quotes you type in, or clearly labelled placeholders. Exact premiums are never published.'))),
      h('div', { class: 'card' }, h('h3', null, 'System status'),
        h('table', { class: 'tbl' }, h('tbody', null, [['AI model', hl.model || 'None (retrieval mode)'], ['Provider order', (hl.providers || []).join(' → ') || '—'], ['Insurers', hl.insurers], ['Policy facts', hl.facts], ['Knowledge passages', hl.knowledgeChunks], ['Crawled chunks / vectors', `${hl.vector.chunks} / ${hl.vector.vectors}`], ['Semantic search', hl.vector.queryEmbedding ? 'On (hybrid)' : hl.vector.vectors ? 'Off - set HF_TOKEN or EMBED_URL' : 'Off - no vectors exported'], ['Server time', new Date(hl.time).toLocaleString()]].map(([a, b]) => h('tr', null, h('td', { class: 'muted' }, a), h('td', null, h('b', null, b)))))),
        h('div', { class: 'note', style: 'margin-top:14px' }, 'Indicative information only. This is not an offer, quotation or contract of insurance; the insurer decides terms after its own underwriting. Confirm everything with a licensed insurance broker.')),
      h('div', { class: 'card', style: 'grid-column:1/-1' }, h('h3', null, 'Privacy'), h('p', { class: 'muted' }, 'Quote-form answers are sent to this app\'s own API to be assessed and are not stored. They are never included in AI prompts - only the chat text you type is.')));
  }

  // ───────────────────────── boot ─────────────────────────
  buildNav();
  $('#theme').addEventListener('click', () => { const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; document.documentElement.dataset.theme = t; try { localStorage.setItem('theme', t); } catch { /* ignore */ } });
  $('#menu').addEventListener('click', () => document.body.classList.toggle('nav-open'));
  $('#scrim').addEventListener('click', () => document.body.classList.remove('nav-open'));
  window.addEventListener('hashchange', route);
  initStatus(); route();
})();
