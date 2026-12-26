// Loaded only on the GitHub Pages copy. Unlocks the encrypted food log in your browser with the key
// from your link (the part after "#", which is never sent to GitHub) and feeds the read-only dashboard.
(function () {
  const pad = (n) => String(n).padStart(2, '0');
  const keyOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const shift = (s, n) => { const [y, m, d] = s.split('-').map(Number); return keyOf(new Date(y, m - 1, d + n)); };

  let raw = new URLSearchParams(location.hash.slice(1)).get('k');
  try {
    if (raw) localStorage.setItem('ct_k', raw);
    else raw = localStorage.getItem('ct_k');
  } catch { /* private browsing: the link still works */ }

  const bytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  let keyPromise = null;
  const key = () => (keyPromise ||= crypto.subtle.importKey('raw', bytes(raw), 'AES-GCM', false, ['decrypt']));
  async function decrypt(buf) {
    const u = new Uint8Array(buf);
    return crypto.subtle.decrypt({ name: 'AES-GCM', iv: u.slice(0, 12) }, await key(), u.slice(12));
  }

  let all = null;
  let fetchedAt = 0;
  async function fetchAll() {
    if (all && Date.now() - fetchedAt < 15_000) return;
    const res = await fetch(`data.enc?t=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) throw new Error('Your tracker hasn’t been published yet. Give it a minute, then refresh.');
    try {
      all = JSON.parse(new TextDecoder().decode(await decrypt(await res.arrayBuffer())));
    } catch {
      throw new Error('This link’s key doesn’t match. Open the page from the link in your summary note in Apple Notes.');
    }
    fetchedAt = Date.now();
  }

  const zero = { calories: 0, protein: 0, carbs: 0, fat: 0 };
  async function day(date) {
    if (!raw) throw new Error('Open this page from the link in your summary note in Apple Notes. That link carries the key that unlocks your data.');
    await fetchAll();
    const today = keyOf(new Date());
    const d = date || today;
    const end = d >= shift(today, -6) ? today : d;
    const history = [];
    for (let i = 6; i >= 0; i--) {
      const x = shift(end, -i);
      history.push({ date: x, calories: all.days[x] ? all.days[x].totals.calories : 0 });
    }
    const dd = all.days[d] || { totals: zero, entries: [] };
    return {
      date: d, today, goal: all.goal, noteName: all.noteName, summaryNote: all.summaryNote,
      totals: dd.totals, entries: dd.entries, history, generatedAt: all.generatedAt,
      status: { notes: { ok: true }, claude: { ok: true }, web: { ok: true }, working: false, pending: all.pending || 0 },
    };
  }

  const photos = new Map();
  function photoUrl(file) {
    if (!photos.has(file)) {
      photos.set(file, fetch(`photos/${file.split('.')[0]}.enc`)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error('missing'))))
        .then(decrypt)
        .then((b) => URL.createObjectURL(new Blob([b], { type: 'image/jpeg' })))
        .catch(() => null));
    }
    return photos.get(file);
  }

  window.CT_STATIC = { day, photoUrl };
})();
