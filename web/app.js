import { DEFAULT_SETTINGS, CHECKS_PER_DAY, normalizeSettings, passesShowFilter, slotTimes, formatSlot, estimateMonthlyCost } from './lib.js';

const $ = (s) => document.querySelector(s);
const DAY = 86400000;
const REPO = 'mike1223q/homedepot-one-penny';
const SETTINGS_PATH = 'config/settings.json';
const state = { stores: [], store: null, data: null, tab: 'watch', sort: 'hot', q: '', settings: normalizeSettings(DEFAULT_SETTINGS), showHidden: false };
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
  const all = Object.values(state.data?.items ?? {});
  const items = state.showHidden ? all : all.filter((i) => passesShowFilter(i, state.settings.show));
  const hidden = all.length - all.filter((i) => passesShowFilter(i, state.settings.show)).length;
  $('#hiddenBar').hidden = hidden === 0;
  $('#hiddenBtn').textContent = state.showHidden
    ? `Hide ${hidden} items under $${state.settings.show.minOrigPrice} original`
    : `Show ${hidden} hidden items (under $${state.settings.show.minOrigPrice} original)`;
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
  const empty = !all.length
    ? 'No data yet for this store. Its first check runs at the next scheduled time.'
    : { watch: 'Nothing close to a penny right now. You’ll get an alert when something drops.', vanished: 'Nothing has vanished recently.', all: 'No clearance items.' }[state.tab];
  $('#list').innerHTML = list.length ? list.map(card).join('') : `<div class="empty">${q ? 'No matches.' : empty}</div>`;
}

async function loadStore(id) {
  state.store = id;
  localStorage.setItem('store', id);
  try { state.data = await getJson(`data/${id}.json`); } catch { state.data = null; }
  render();
}

function buildStoreSelect() {
  const sel = $('#storeSel');
  sel.innerHTML = state.stores.map((st) => `<option value="${esc(st.id)}">${esc(st.name)} #${esc(st.id)}</option>`).join('');
  sel.hidden = state.stores.length < 2;
  if (state.store) sel.value = state.store;
}

async function init() {
  try { state.settings = normalizeSettings(await getJson('settings.json')); } catch { /* keep defaults */ }
  let indexStores = [];
  try { indexStores = (await getJson('data/index.json')).stores; } catch { /* no data yet */ }
  state.stores = state.settings.stores.length ? state.settings.stores : indexStores;
  buildStoreSelect();
  const sel = $('#storeSel');
  const saved = localStorage.getItem('store');
  const first = state.stores.find((s) => s.id === saved)?.id ?? state.stores[0]?.id;
  if (first) { sel.value = first; await loadStore(first); } else render();
}

$('#tabs').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { state.tab = b.dataset.tab; render(); } });
$('#sort').addEventListener('change', (e) => { state.sort = e.target.value; render(); });
$('#search').addEventListener('input', (e) => { state.q = e.target.value.trim(); render(); });
$('#storeSel').addEventListener('change', (e) => loadStore(e.target.value));
$('#hiddenBtn').addEventListener('click', () => { state.showHidden = !state.showHidden; render(); });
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

// ---------- Settings ----------
let draft = null;
const itemsCache = {};

async function cacheItems(id) {
  if (itemsCache[id] !== undefined) return;
  try { itemsCache[id] = Object.values((await getJson(`data/${id}.json`)).items ?? {}); } catch { itemsCache[id] = undefined; }
}

function knownItems() {
  return Object.fromEntries(Object.entries(itemsCache).filter(([, v]) => Array.isArray(v)));
}

function renderSettings() {
  $('#storeList').innerHTML = draft.stores.map((st) => `<li><span><b>${esc(st.name)}</b> #${esc(st.id)}${st.zip ? ` · ${esc(st.zip)}` : ''}</span>
    <button type="button" class="ghost" data-remove="${esc(st.id)}" ${draft.stores.length < 2 ? 'disabled title="Keep at least one store"' : ''}>Remove</button></li>`).join('');
  $('#minPct').value = draft.scan.minPercentOff;
  $('#minPctRange').value = draft.scan.minPercentOff;
  $('#inStock').checked = draft.scan.inStockOnly;
  $('#minOrig').value = draft.show.minOrigPrice;
  $('#checks').value = String(draft.checksPerDay);
  $('#checksTimes').textContent = `${slotTimes(draft.checksPerDay).map(formatSlot).join(', ')} Eastern`;
  $('#costEst').textContent = '~$' + estimateMonthlyCost(draft, knownItems()).toFixed(2);
}

function readForm() {
  draft = normalizeSettings({
    ...draft,
    scan: { minPercentOff: $('#minPct').value, inStockOnly: $('#inStock').checked },
    show: { minOrigPrice: $('#minOrig').value },
    checksPerDay: $('#checks').value,
  });
  renderSettings();
}

function setMsg(text, kind = '') {
  const m = $('#saveMsg');
  m.textContent = text;
  m.className = kind;
}

async function openSettings() {
  draft = normalizeSettings(structuredClone(state.settings));
  if (!draft.stores.length) draft.stores = state.stores.map((st) => ({ id: st.id, name: st.name, zip: st.zip ?? '' }));
  $('#checks').innerHTML = CHECKS_PER_DAY.map((n) => `<option value="${n}">${n} ${n === 1 ? 'check' : 'checks'} a day</option>`).join('');
  $('#ghToken').value = localStorage.getItem('ghToken') ?? '';
  setMsg('');
  await Promise.all(draft.stores.map((st) => cacheItems(st.id)));
  renderSettings();
  $('#settingsDlg').showModal();
}

const b64 = (str) => btoa(String.fromCharCode(...new TextEncoder().encode(str)));

async function saveSettings() {
  readForm();
  const token = $('#ghToken').value.trim();
  if (!token) return setMsg('Paste your GitHub key first (see "How to get one").', 'err');
  setMsg('Saving…');
  const api = `https://api.github.com/repos/${REPO}/contents/${SETTINGS_PATH}`;
  const headers = { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
  try {
    const cur = await fetch(`${api}?ref=main&t=${Date.now()}`, { headers, cache: 'no-store' });
    if (cur.status === 401) throw new Error('GitHub rejected the key. Check it was copied fully, or make a new one.');
    if (cur.status === 403 || cur.status === 404) throw new Error('The key can’t see this repository. Give it access to homedepot-one-penny with Contents: Read and write.');
    if (!cur.ok) throw new Error(`GitHub error ${cur.status}`);
    const { sha } = await cur.json();
    const put = await fetch(api, {
      method: 'PUT',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'settings: update from app', content: b64(JSON.stringify(draft, null, 2) + '\n'), sha, branch: 'main' }),
    });
    if (put.status === 403 || put.status === 404) throw new Error('The key can read but not save. Set Contents to “Read and write”.');
    if (put.status === 409) throw new Error('Settings changed somewhere else. Close and open Settings, then try again.');
    if (!put.ok) throw new Error(`GitHub error ${put.status}`);
    localStorage.setItem('ghToken', token);
    state.settings = draft;
    state.stores = draft.stores;
    buildStoreSelect();
    if (!state.stores.some((st) => st.id === state.store)) await loadStore(state.stores[0].id); else render();
    setMsg('Saved ✓ Applies from the next check.', 'ok');
  } catch (e) {
    setMsg(e.message.includes('Failed to fetch') ? 'No connection to GitHub. Try again.' : e.message, 'err');
  }
}

$('#settingsBtn').addEventListener('click', openSettings);
$('#settingsClose').addEventListener('click', () => $('#settingsDlg').close());
$('#settingsForm').addEventListener('input', (e) => {
  if (e.target.id === 'minPctRange') $('#minPct').value = e.target.value;
  if (['minPct', 'minPctRange', 'inStock', 'minOrig', 'checks'].includes(e.target.id)) readForm();
});
$('#storeList').addEventListener('click', (e) => {
  const id = e.target.closest('[data-remove]')?.dataset.remove;
  if (!id) return;
  draft.stores = draft.stores.filter((st) => st.id !== id);
  renderSettings();
});
$('#addStoreBtn').addEventListener('click', async () => {
  const id = $('#newId').value.trim().replace(/^#/, '');
  if (!/^\d{1,5}$/.test(id)) return setMsg('Store number should be digits only, like 4645.', 'err');
  if (draft.stores.some((st) => st.id === id)) return setMsg(`Store #${id} is already in the list.`, 'err');
  draft.stores.push({ id, name: $('#newName').value.trim() || `Store #${id}`, zip: $('#newZip').value.trim() });
  for (const f of ['#newId', '#newName', '#newZip']) $(f).value = '';
  $('#addStore').open = false;
  await cacheItems(id);
  setMsg(`Added store #${id}. Tap Save to keep it.`);
  renderSettings();
});
$('#saveBtn').addEventListener('click', saveSettings);

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
init();
