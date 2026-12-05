const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => Math.round(n || 0).toLocaleString();
const pad = (n) => String(n).padStart(2, '0');
const keyOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseDay = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const shift = (s, n) => { const d = parseDay(s); d.setDate(d.getDate() + n); return keyOf(d); };

// On the GitHub Pages copy, static.js provides the data and the page is read-only.
const STATIC = window.CT_STATIC || null;

let viewDate = null; // null = always show today
let data = null;
let editing = null; // entry id whose calories are being edited
let undo = null;

function dayTitle(date, today) {
  if (date === today) return 'Today';
  if (date === shift(today, -1)) return 'Yesterday';
  return parseDay(date).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
}

function ago(iso) {
  if (!iso) return '';
  const s = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000));
  if (s < 10) return 'just now';
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  return new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

async function post(url, body = {}) {
  if (STATIC) return {};
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return res.json();
}

let loading = null;
async function load() {
  if (loading) { loading.again = true; return; }
  loading = { again: false };
  try {
    if (STATIC) {
      data = await STATIC.day(viewDate);
    } else {
      const res = await fetch(`/api/day${viewDate ? `?date=${viewDate}` : ''}`);
      data = await res.json();
    }
    render();
  } catch (err) {
    renderOffline(err);
  } finally {
    const again = loading.again;
    loading = null;
    if (again) load();
  }
}

function render() {
  const { date, today, goal, totals } = data;
  document.title = date === today ? `${fmt(totals.calories)} kcal · Calorie Tracker` : 'Calorie Tracker';
  $('dayName').textContent = dayTitle(date, today);
  $('goToday').hidden = date === today;
  $('next').disabled = date >= today;

  // summary
  $('eaten').textContent = fmt(totals.calories);
  const C = 2 * Math.PI * 52;
  const ring = $('ringFill');
  ring.style.strokeDasharray = `${C}`;
  ring.style.strokeDashoffset = `${C * (1 - Math.min(1, totals.calories / goal))}`;
  const diff = goal - totals.calories;
  $('leftLine').innerHTML = diff >= 0
    ? `<strong>${fmt(diff)}</strong> kcal ${date === today ? 'left today' : 'under goal'}`
    : `<strong>${fmt(-diff)}</strong> kcal over goal`;
  $('goalNum').textContent = fmt(goal);
  $('mProtein').textContent = `${fmt(totals.protein)} g`;
  $('mCarbs').textContent = `${fmt(totals.carbs)} g`;
  $('mFat').textContent = `${fmt(totals.fat)} g`;
  $('helpNote').textContent = data.noteName;
  if (data.summaryNote) $('helpSummary').textContent = data.summaryNote;
  if (STATIC) { $('editGoal').hidden = true; $('syncNow').hidden = true; }

  renderChart();
  renderList();
  renderStatus();
}

// ---------- 7-day chart ----------
function niceStep(max) {
  for (const s of [250, 500, 1000, 2000, 5000]) if (max / s <= 4) return s;
  return 10000;
}

function barPath(x0, x1, y, yb) {
  const r = Math.min(4, (x1 - x0) / 2, yb - y);
  return `M${x0},${yb}V${y + r}Q${x0},${y} ${x0 + r},${y}H${x1 - r}Q${x1},${y} ${x1},${y + r}V${yb}Z`;
}

function renderChart() {
  const el = $('chart');
  const W = Math.max(260, el.clientWidth);
  const H = el.clientHeight || 220;
  const m = { l: 42, r: 8, t: 22, b: 26 };
  const iw = W - m.l - m.r;
  const ih = H - m.t - m.b;
  const hist = data.history;
  const top = Math.max(data.goal * 1.15, ...hist.map((h) => h.calories * 1.08), 500);
  const step = niceStep(top);
  const yMax = Math.ceil(top / step) * step;
  const y = (v) => m.t + ih - (v / yMax) * ih;
  const band = iw / hist.length;
  const bw = Math.min(24, band * 0.55);
  let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Calories per day, last 7 days">`;
  for (let v = 0; v <= yMax; v += step) {
    s += `<line class="gridline" x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}"/>`;
    s += `<text class="tick" x="${m.l - 8}" y="${y(v) + 4}" text-anchor="end">${v >= 10000 ? `${v / 1000}K` : v.toLocaleString()}</text>`;
  }
  hist.forEach((h, i) => {
    const cx = m.l + band * (i + 0.5);
    const sel = h.date === data.date;
    const label = parseDay(h.date).toLocaleDateString(undefined, { weekday: 'short' });
    const full = parseDay(h.date).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
    s += `<rect class="hit" data-i="${i}" x="${m.l + band * i}" y="${m.t}" width="${band}" height="${ih}" tabindex="0" role="button" aria-label="${esc(full)}: ${fmt(h.calories)} kcal"/>`;
    if (h.calories > 0) s += `<path class="bar${sel ? '' : ' dim'}" d="${barPath(cx - bw / 2, cx + bw / 2, y(h.calories), y(0))}"/>`;
    if (sel && h.calories > 0) s += `<text class="tick" x="${cx}" y="${y(h.calories) - 6}" text-anchor="middle" style="fill:var(--text);font-weight:600">${fmt(h.calories)}</text>`;
    s += `<text class="daytick${sel ? ' sel' : ''}" x="${cx}" y="${H - 6}" text-anchor="middle">${esc(label)}</text>`;
  });
  s += `<line class="goalline" x1="${m.l}" x2="${W - m.r}" y1="${y(data.goal)}" y2="${y(data.goal)}"/>`;
  s += `<text class="goal-label" x="${W - m.r}" y="${y(data.goal) - 5}" text-anchor="end">Goal ${fmt(data.goal)}</text>`;
  s += '</svg>';
  el.innerHTML = s;

  const logged = hist.filter((h) => h.calories > 0);
  $('weekAvg').textContent = logged.length ? `avg ${fmt(logged.reduce((a, h) => a + h.calories, 0) / logged.length)} kcal/day` : '';
  $('weekTable').innerHTML = `<caption>Calories per day</caption><tr><th>Day</th><th>kcal</th></tr>${hist.map((h) => `<tr><td>${h.date}</td><td>${h.calories}</td></tr>`).join('')}`;

  const tip = $('tip');
  const card = el.parentElement;
  el.querySelectorAll('.hit').forEach((r) => {
    const h = hist[+r.dataset.i];
    const show = () => {
      const cr = card.getBoundingClientRect();
      const rr = r.getBoundingClientRect();
      tip.innerHTML = `${esc(parseDay(h.date).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }))} · <b>${fmt(h.calories)}</b> kcal`;
      tip.hidden = false;
      const barTop = r.ownerSVGElement.getBoundingClientRect().top + (y(Math.max(h.calories, 0)) / H) * r.ownerSVGElement.getBoundingClientRect().height;
      const left = Math.min(Math.max(rr.left + rr.width / 2 - cr.left, 70), cr.width - 70);
      tip.style.left = `${left}px`;
      tip.style.top = `${barTop - cr.top - 8}px`;
    };
    const hide = () => { tip.hidden = true; };
    const go = () => { viewDate = h.date === data.today ? null : h.date; load(); };
    r.addEventListener('mouseenter', show);
    r.addEventListener('focus', show);
    r.addEventListener('mouseleave', hide);
    r.addEventListener('blur', hide);
    r.addEventListener('click', go);
    r.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
  });
}

// ---------- entries ----------
const NOTE_ICON = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M7 8h10M7 12h10M7 16h6"/></svg>';

function kcalCell(e) {
  if (e.status === 'pending') return '<span class="skeleton" aria-label="Estimating"></span>';
  if (e.status === 'ignored') return '<span class="muted">—</span>';
  if (e.status === 'error') return '<span class="muted">?</span>';
  if (editing === e.id) {
    return `<form class="kcal-form" data-id="${e.id}"><input class="kcal-input" type="number" min="0" step="1" value="${e.manualCalories ?? e.calories}" aria-label="Calories"></form>`;
  }
  const v = e.manualCalories ?? e.calories;
  if (STATIC) {
    return `<span class="kcal${e.counted ? '' : ' struck'}">${fmt(v)} <small>kcal</small></span>
    ${e.manualCalories != null ? `<div class="edited">you set this · Claude said ${fmt(e.calories)}</div>` : ''}`;
  }
  return `<button class="kcal${e.counted ? '' : ' struck'}" data-edit="${e.id}" title="Click to change">${fmt(v)} <small>kcal</small></button>
    ${e.manualCalories != null ? `<div class="edited">you set this · Claude said ${fmt(e.calories)}</div>` : ''}`;
}

function renderList() {
  const list = $('list');
  const { entries, date, today } = data;
  if (!entries.length) {
    list.innerHTML = `<li class="empty">${date === today
      ? `Nothing logged yet today.<br>Open <strong>${esc(data.noteName)}</strong> in Apple Notes and type what you ate, or add a photo of your meal. It shows up here within a few seconds.`
      : 'Nothing logged on this day.'}</li>`;
    return;
  }
  list.innerHTML = entries.map((e) => {
    const time = new Date(e.loggedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    const thumb = e.photo && STATIC
      ? `<button class="thumb" data-file="${esc(e.photo)}" aria-label="View photo"><img data-file="${esc(e.photo)}" alt=""></button>`
      : e.photo
      ? `<button class="thumb" data-photo="/photos/${esc(e.photo)}" aria-label="View photo"><img src="/photos/${esc(e.photo)}" alt="" loading="lazy"></button>`
      : `<div class="thumb">${e.kind === 'photo' ? '📷' : NOTE_ICON}</div>`;
    const main = e.kind === 'photo' ? (e.description || 'Photo') : e.text;
    const desc = e.kind === 'photo' ? '' : (e.description && e.description.toLowerCase() !== e.text.toLowerCase() ? e.description : '');
    const meta = [`<span>${e.kind === 'photo' ? 'Photo' : 'Typed'} · ${esc(time)}</span>`];
    if (e.status === 'pending') meta.push('<span>Claude is estimating…</span>');
    if (e.status === 'ignored') meta.push('<span class="pill">Not food, not counted</span>');
    if (e.status === 'error') meta.push(`<span class="pill bad" title="${esc(e.error)}">Couldn't estimate</span>`);
    if (e.status === 'done' && e.confidence === 'low') meta.push('<span class="pill warn">Rough estimate</span>');
    const countBtn = (label) => (STATIC ? '' : `<button class="link-btn" data-count="${e.id}">${label}</button>`);
    if (e.status === 'done' && e.duplicateOf && !e.counted) meta.push(`<span class="pill">Same as “${esc(e.duplicateOf)}”, counted once</span>${countBtn('Count it too')}`);
    else if (e.status === 'done' && !e.counted) meta.push(`<span class="pill">Not counted</span>${countBtn('Count it')}`);
    if (!e.inNote) meta.push('<span class="pill">No longer in note</span>');
    if (e.status === 'done' && e.counted) meta.push(`<span>P ${fmt(e.protein)} · C ${fmt(e.carbs)} · F ${fmt(e.fat)} g</span>`);
    if (!STATIC) {
      if (e.status !== 'pending') meta.push(`<button class="link-btn" data-retry="${e.id}">${e.status === 'error' ? 'Try again' : 'Re-estimate'}</button>`);
      meta.push(`<button class="link-btn" data-hide="${e.id}">Remove</button>`);
    }
    const dim = e.status === 'ignored' || (e.status === 'done' && !e.counted);
    return `<li class="item${dim ? ' dim' : ''}">
      ${thumb}
      <div class="what">
        <div class="main">${esc(main)}</div>
        ${desc ? `<div class="desc">${esc(desc)}</div>` : ''}
        <div class="meta">${meta.join('')}</div>
      </div>
      <div class="right">${kcalCell(e)}</div>
    </li>`;
  }).join('');

  if (STATIC) {
    list.querySelectorAll('img[data-file]').forEach((img) => {
      STATIC.photoUrl(img.dataset.file).then((u) => { if (u) img.src = u; });
    });
  }

  const form = list.querySelector('.kcal-form');
  if (form) {
    const input = form.querySelector('input');
    input.focus();
    input.select();
    const done = async (saveIt) => {
      if (editing !== form.dataset.id) return;
      editing = null;
      if (saveIt) await post(`/api/entries/${form.dataset.id}`, { manualCalories: input.value === '' ? null : Number(input.value) });
      load();
    };
    form.addEventListener('submit', (ev) => { ev.preventDefault(); done(true); });
    input.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') done(false); });
    input.addEventListener('blur', () => done(true));
  }
}

$('list').addEventListener('click', async (ev) => {
  const t = ev.target.closest('button');
  if (!t) return;
  if (t.dataset.edit) { editing = t.dataset.edit; renderList(); }
  if (t.dataset.count) { await post(`/api/entries/${t.dataset.count}`, { counted: true }); load(); }
  if (t.dataset.retry) { await post(`/api/entries/${t.dataset.retry}/retry`); load(); }
  if (t.dataset.hide) {
    const e = data.entries.find((x) => x.id === t.dataset.hide);
    await post(`/api/entries/${t.dataset.hide}`, { hidden: true });
    const id = t.dataset.hide;
    undo = { id, label: e ? (e.text || e.description || 'photo') : 'entry' };
    setTimeout(() => { if (undo && undo.id === id) { undo = null; renderStatus(); } }, 10_000);
    load();
  }
  if (t.dataset.photo || t.dataset.file) {
    const src = t.dataset.file ? await STATIC.photoUrl(t.dataset.file) : t.dataset.photo;
    if (!src) return;
    const v = document.createElement('div');
    v.className = 'viewer';
    v.innerHTML = `<img src="${esc(src)}" alt="Food photo">`;
    v.addEventListener('click', () => v.remove());
    document.addEventListener('keydown', function esc2(k) { if (k.key === 'Escape') { v.remove(); document.removeEventListener('keydown', esc2); } });
    document.body.appendChild(v);
  }
});

// ---------- status ----------
function renderStatus() {
  const st = data.status;
  const banners = [];
  if (st.notes.ok === false) banners.push(`<div class="banner bad" role="alert">${esc(st.notes.message)}</div>`);
  if (st.claude.ok === false) {
    if (/claude auth login/.test(st.claude.message)) {
      banners.push(`<div class="banner warn" role="alert"><div>Claude needs you to sign in again before it can estimate calories. In Terminal, run <code>claude auth login</code><button class="btn" id="copyLogin">Copy</button><br>Anything you've logged is waiting and updates on its own once you're signed in.</div></div>`);
    } else {
      banners.push(`<div class="banner warn" role="alert">${esc(st.claude.message)}</div>`);
    }
  }
  if (st.web && st.web.ok === false && !STATIC) banners.push(`<div class="banner warn" role="alert">${esc(st.web.message)}</div>`);
  if (STATIC && data.generatedAt && Date.now() - Date.parse(data.generatedAt) > 2 * 3600 * 1000) {
    banners.push(`<div class="banner warn" role="alert">Your Mac last sent an update ${esc(ago(data.generatedAt))}. New food will show up once it's awake with the tracker running.</div>`);
  }
  if (undo) banners.push(`<div class="banner warn">Removed “${esc(undo.label)}” from the tracker. <button class="btn" id="undoBtn">Undo</button></div>`);
  $('banners').innerHTML = banners.join('');
  const copy = $('copyLogin');
  if (copy) copy.onclick = () => { navigator.clipboard.writeText('claude auth login'); copy.textContent = 'Copied'; };
  const ub = $('undoBtn');
  if (ub) ub.onclick = async () => { const id = undo.id; undo = null; await post(`/api/entries/${id}`, { hidden: false }); load(); };

  const n = st.pending;
  $('working').textContent = n ? `Estimating ${n} item${n === 1 ? '' : 's'}…` : '';
  const cp = $('copyPhone');
  if (!STATIC && data.webUrl) {
    cp.hidden = false;
    cp.onclick = () => { navigator.clipboard.writeText(data.webUrl); cp.textContent = 'Copied'; setTimeout(() => { cp.textContent = 'Copy phone link'; }, 2000); };
  }
  renderSync();
}

function renderSync() {
  if (!data) return;
  if (STATIC) {
    const fresh = data.generatedAt && Date.now() - Date.parse(data.generatedAt) < 2 * 3600 * 1000;
    $('syncDot').className = `dot ${fresh ? 'ok' : 'bad'}`;
    $('syncText').textContent = data.generatedAt ? `Updated from your Mac ${ago(data.generatedAt)}` : '';
    return;
  }
  const s = data.status.notes;
  $('syncDot').className = `dot ${s.ok ? 'ok' : s.ok === false ? 'bad' : ''}`;
  $('syncText').textContent = s.ok ? `${s.message} · checked ${ago(s.lastSync)}` : s.message;
}

function renderOffline(err) {
  $('syncDot').className = 'dot bad';
  if (STATIC) {
    const msg = err && err.message ? err.message : 'Couldn’t load your tracker. Check your connection and refresh.';
    $('syncText').textContent = msg;
    if (!data) $('list').innerHTML = `<li class="empty">${esc(msg)}</li>`;
    return;
  }
  $('syncText').textContent = location.hostname === 'localhost'
    ? 'Calorie Tracker isn’t running. Double-click “Start Calorie Tracker” to start it.'
    : 'Can’t reach your Mac. Check that it’s on, the tracker is running, and your phone is on the same Wi-Fi.';
}

// ---------- controls ----------
$('prev').onclick = () => { viewDate = shift(data.date, -1); load(); };
$('next').onclick = () => { const d = shift(data.date, 1); viewDate = d >= data.today ? null : d; load(); };
$('goToday').onclick = () => { viewDate = null; load(); };
$('syncNow').onclick = async () => { $('syncText').textContent = 'Checking Apple Notes…'; await post('/api/sync'); load(); };
$('editGoal').onclick = () => {
  $('goalView').hidden = true;
  $('goalForm').hidden = false;
  $('goalInput').value = data.goal;
  $('goalInput').focus();
};
$('goalForm').onsubmit = async (ev) => {
  ev.preventDefault();
  await post('/api/settings', { goal: Number($('goalInput').value) });
  $('goalForm').hidden = true;
  $('goalView').hidden = false;
  load();
};
document.addEventListener('keydown', (ev) => {
  if (ev.target.closest('input, textarea') || !data) return;
  if (ev.key === 'ArrowLeft') $('prev').click();
  if (ev.key === 'ArrowRight' && !$('next').disabled) $('next').click();
});

let resizeTimer;
window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => data && renderChart(), 120); });

// live updates: from the Mac's server, or by re-checking GitHub every 20 seconds on the phone page
if (STATIC) {
  setInterval(() => { if (!document.hidden) load(); }, 20_000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
} else {
  const events = new EventSource('/api/events');
  events.onmessage = () => { if (!editing) load(); };
  events.onerror = () => renderOffline();
  events.onopen = () => load();
}

setInterval(renderSync, 5000);
let lastLocalDay = keyOf(new Date());
setInterval(() => { const d = keyOf(new Date()); if (d !== lastLocalDay) { lastLocalDay = d; load(); } }, 60_000);
load();
