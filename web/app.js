const $ = (s) => document.querySelector(s);
const DAY = 86400000;
const state = { stores: [], store: null, data: null, tab: 'watch', sort: 'hot', q: '' };
const STAGE_LABEL = { penny: '1¢!', final: '.02 final', late: '.03 late', mid: '.04', early: '.06' };

const money = (p) => (p == null ? '' : '$' + Number(p).toFixed(2));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const daysAt = (it) => Math.max(0, Math.floor((Date.now() - new Date(it.priceSince)) / DAY));
const pctOff = (it) => (it.origPrice > it.price ? Math.round((1 - it.price / it.origPrice) * 100) : 0);
const ago = (iso) => {
  if (!iso) return 'never';
  const m = Math.round((Date.now() - new Date(iso)) / 60000);
  if (m < 60) return `${m} min ago`;
  if (m < 48 * 60) return `${Math.round(m / 60)} h ago`;
  return `${Math.round(m / 1440)} days ago`;
};

async function getJson(url) {
  const r = await fetch(`${url}?t=${Date.now()}`, { cache: 'no-store' });
  if (!r.ok) throw new Error(`${r.status}`);
  return r.json();
}

function inTab(it, tab) {
  if (tab === 'vanished') return it.vanished;
  if (tab === 'watch') return !it.vanished && it.flags?.includes('watch');
  return !it.vanished;
}

const hotScore = (it) =>
  ({ penny: 4000, final: 3000, late: 2000, mid: 1000, early: 500 }[it.stage] ?? 0) + Math.min(daysAt(it), 365);
const SORTS = {
  hot: (a, b) => hotScore(b) - hotScore(a),
  days: (a, b) => daysAt(b) - daysAt(a),
  off: (a, b) => pctOff(b) - pctOff(a),
  price: (a, b) => a.price - b.price,
  recent: (a, b) => new Date(b.priceSince) - new Date(a.priceSince),
};

function card(it) {
  const off = pctOff(it);
  const d = daysAt(it);
  const badges = [
    STAGE_LABEL[it.stage] && `<span class="badge ${it.stage}">${STAGE_LABEL[it.stage]}</span>`,
    it.flags?.includes('hot') && !it.vanished && '<span class="badge hot">🔥 HOT</span>',
    it.vanished && '<span class="badge vanished">gone from listing</span>',
  ].filter(Boolean).join('');
  const meta = [
    it.vanished ? `last seen ${ago(it.lastSeen)}` : `${d} day${d === 1 ? '' : 's'} at this price`,
    it.stock != null && `${it.stock} in store`,
    it.aisle,
    it.dept,
  ].filter(Boolean).map(esc).join(' · ');
  const img = it.image ? `<img loading="lazy" src="${esc(it.image)}" alt="">` : '<div class="noimg"></div>';
  return `<a class="card ${it.flags?.includes('hot') ? 'hot' : ''}" href="${esc(it.url)}" target="_blank" rel="noopener">
    ${img}
    <div class="info">
      <div class="name">${esc(it.name)}</div>
      <div class="price"><span class="now">${money(it.price)}</span>${it.origPrice > it.price ? `<span class="was">${money(it.origPrice)}</span><span class="off">-${off}%</span>` : ''}</div>
      <div class="badges">${badges}</div>
      <div class="meta">${meta}</div>
      <div class="meta">Item #${esc(it.id)}</div>
    </div></a>`;
}

function render() {
  const items = Object.values(state.data?.items ?? {});
  for (const t of ['watch', 'all', 'vanished']) $(`#c${t[0].toUpperCase()}${t.slice(1)}`).textContent = items.filter((i) => inTab(i, t)).length;
  document.querySelectorAll('#tabs button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === state.tab)));

  const d = state.data;
  const status = $('#status');
  status.className = '';
  if (!d?.lastScan && !d?.lastAttempt) status.textContent = 'No scan yet';
  else if (d.scanOk === false) { status.className = 'bad'; status.textContent = `Last check failed ${ago(d.lastAttempt ?? d.lastScan)}`; }
  else status.textContent = `Checked ${ago(d.lastScan)}`;

  const q = state.q.toLowerCase();
  const list = items
    .filter((i) => inTab(i, state.tab))
    .filter((i) => !q || [i.name, i.aisle, i.dept, i.id].some((v) => String(v ?? '').toLowerCase().includes(q)))
    .sort(SORTS[state.sort]);
  const empty = !items.length
    ? 'No data yet. The first check runs automatically within a few hours.'
    : { watch: 'Nothing at .03 / .02 right now. You’ll get an alert when something drops.', vanished: 'Nothing has vanished recently.', all: 'No clearance items.' }[state.tab];
  $('#list').innerHTML = list.length ? list.map(card).join('') : `<div class="empty">${q ? 'No matches.' : empty}</div>`;
}

async function loadStore(id) {
  state.store = id;
  localStorage.setItem('store', id);
  try { state.data = await getJson(`data/${id}.json`); } catch { state.data = null; }
  render();
}

async function init() {
  try {
    state.stores = (await getJson('data/index.json')).stores;
  } catch {
    state.stores = [];
  }
  const sel = $('#storeSel');
  sel.innerHTML = state.stores.map((s) => `<option value="${esc(s.id)}">${esc(s.name)} #${esc(s.id)}</option>`).join('');
  sel.hidden = state.stores.length < 2;
  const saved = localStorage.getItem('store');
  const first = state.stores.find((s) => s.id === saved)?.id ?? state.stores[0]?.id;
  if (first) { sel.value = first; await loadStore(first); } else render();
}

$('#tabs').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { state.tab = b.dataset.tab; render(); } });
$('#sort').addEventListener('change', (e) => { state.sort = e.target.value; render(); });
$('#search').addEventListener('input', (e) => { state.q = e.target.value.trim(); render(); });
$('#storeSel').addEventListener('change', (e) => loadStore(e.target.value));
document.addEventListener('visibilitychange', () => { if (!document.hidden && state.store) loadStore(state.store); });

// ---------- Alerts ----------
const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent);
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;

function b64ToBytes(b64) {
  const s = atob((b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}

async function showAlerts() {
  const body = $('#alertsBody');
  const key = window.PENNY_CONFIG?.vapidPublicKey;
  if (isIOS && !standalone) {
    body.innerHTML = '<p>On iPhone, alerts only work from the home-screen app:</p><ol><li>Tap the <b>Share</b> button in Safari</li><li>Tap <b>Add to Home Screen</b></li><li>Open <b>Pennies</b> from your home screen and tap 🔔 again</li></ol>';
  } else if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    body.innerHTML = '<p>This browser doesn’t support push alerts. Try Safari (iPhone, from home screen) or Chrome (Android).</p>';
  } else if (!key) {
    body.innerHTML = '<p>Alerts aren’t set up on the server yet.</p>';
  } else {
    body.innerHTML = '<p>Turn on alerts to get a notification when an item hits .03 / .02 or vanishes.</p><button type="button" class="primary" id="enableBtn">Turn on alerts</button><div id="subOut"></div>';
    $('#enableBtn').onclick = async () => {
      try {
        const perm = await Notification.requestPermission();
        if (perm !== 'granted') throw new Error('Notifications were not allowed. Enable them in Settings → Notifications.');
        const reg = await navigator.serviceWorker.ready;
        const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key) }));
        const code = JSON.stringify(sub);
        $('#subOut').innerHTML = `<p><b>Almost done.</b> Copy this code and send it to Claude (or add it to the <code>PUSH_SUBSCRIPTIONS</code> secret on GitHub). That links this phone to the alerts.</p><textarea readonly>${esc(code)}</textarea><button type="button" class="primary" id="copyBtn">Copy code</button>`;
        $('#copyBtn').onclick = async () => { await navigator.clipboard.writeText(code); $('#copyBtn').textContent = 'Copied ✓'; };
      } catch (e) {
        $('#subOut').innerHTML = `<p class="bad">${esc(e.message)}</p>`;
      }
    };
  }
  $('#alertsDlg').showModal();
}
$('#alertsBtn').addEventListener('click', showAlerts);

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
init();
