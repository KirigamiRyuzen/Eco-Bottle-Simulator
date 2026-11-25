import Chart from 'chart.js/auto';
import {
  firebaseConfigured,
  authRequired,
  watchAuth,
  loginWithEmail,
  logout,
  loadFirebaseDashboard,
} from './firebase.js';
import './styles.css';

const NODE_IDS = ['ESP1', 'ESP2', 'ESP3', 'ESP4', 'ESP5'];
const ONLINE_TIMEOUT_MS = 30_000;
const TABLE_LIMIT = 100;
const state = {
  range: 'live',
  type: 'raw',
  device: 'all',
  metric: 'temperature',
  nodes: {},
  records: [],
  loading: false,
  demo: !firebaseConfigured,
  chart: null,
  refreshTimer: null,
};

const $ = (id) => document.getElementById(id);
const els = {
  connectionPill: $('connectionPill'), connectionText: $('connectionText'),
  refreshBtn: $('refreshBtn'), exportBtn: $('exportBtn'), tableExportBtn: $('tableExportBtn'), logoutBtn: $('logoutBtn'),
  notice: $('notice'), currentDate: $('currentDate'), deviceSelect: $('deviceSelect'), rangeSelect: $('rangeSelect'), typeSelect: $('typeSelect'),
  onlineCount: $('onlineCount'), onlineFoot: $('onlineFoot'), dataCount: $('dataCount'), lastUpdate: $('lastUpdate'), lastUpdateFoot: $('lastUpdateFoot'), selectedStatus: $('selectedStatus'), selectedStatusFoot: $('selectedStatusFoot'),
  deviceGrid: $('deviceGrid'), sensorFocusLabel: $('sensorFocusLabel'), sensorTemperature: $('sensorTemperature'), sensorTemperatureFoot: $('sensorTemperatureFoot'), sensorMoisture: $('sensorMoisture'), sensorMoistureFoot: $('sensorMoistureFoot'), moistureMeter: $('moistureMeter'), sensorGas: $('sensorGas'), sensorGasUnit: $('sensorGasUnit'), gasDescription: $('gasDescription'), sensorGasFoot: $('sensorGasFoot'),
  metricTabs: $('metricTabs'), historyChart: $('historyChart'), emptyChart: $('emptyChart'), chartSubtitle: $('chartSubtitle'), infoType: $('infoType'), infoRange: $('infoRange'), infoDevice: $('infoDevice'), infoRecords: $('infoRecords'),
  logHead: $('logHead'), logBody: $('logBody'), recordCount: $('recordCount'), tableFoot: $('tableFoot'),
  authOverlay: $('authOverlay'), loginForm: $('loginForm'), loginEmail: $('loginEmail'), loginPassword: $('loginPassword'), authError: $('authError'), loginButton: $('loginButton'),
};

function showNotice(message, kind = 'info') {
  els.notice.textContent = message;
  els.notice.className = `notice ${kind}`;
  els.notice.hidden = false;
}
function hideNotice() { els.notice.hidden = true; }
function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}
function formatNumber(value, digits = 1) {
  const number = Number(value);
  return Number.isFinite(number) ? number.toLocaleString('id-ID', { maximumFractionDigits: digits, minimumFractionDigits: digits }) : '—';
}
function toMillis(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const numeric = Number(value);
    if (Number.isFinite(numeric) && numeric > 0) return numeric;
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? null : parsed;
  }
  return null;
}
function formatDateTime(value, options = {}) {
  const millis = toMillis(value);
  if (!millis) return '—';
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    ...options,
  }).format(new Date(millis));
}
function formatShortTime(value) {
  const millis = toMillis(value);
  if (!millis) return '—';
  return new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit' }).format(new Date(millis));
}
function rangeHours() {
  if (state.range === 'all') return null;
  return state.range === 'live' ? 6 : Number(state.range);
}
function rangeLabel() {
  if (state.range === 'live') return 'Live · 6 jam';
  if (state.range === 'all') return 'Semua waktu';
  return `${state.range} jam terakhir`;
}
function getFilteredRecords() {
  return state.records
    .filter((record) => state.device === 'all' || record.node === state.device)
    .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
}
function getLatestRecord(nodeId) {
  const meta = state.nodes[nodeId];
  if (state.type === 'raw' && meta?.latest && meta.latest.timestamp) return meta.latest;
  return state.records
    .filter((record) => record.node === nodeId)
    .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0))[0] || null;
}
function getLastSeen(nodeId) {
  const meta = state.nodes[nodeId] || {};
  const latest = getLatestRecord(nodeId);
  return meta.last_seen || latest?.timestamp || null;
}
function isOnline(nodeId) {
  const lastSeen = getLastSeen(nodeId);
  return Boolean(lastSeen && Date.now() - lastSeen <= ONLINE_TIMEOUT_MS);
}
function getFocusNode() {
  if (state.device !== 'all') return state.device;
  return [...NODE_IDS].sort((a, b) => (getLastSeen(b) || 0) - (getLastSeen(a) || 0))[0];
}
function gasValue(record) {
  if (!record) return null;
  if (state.type === 'aggregated' && record.ch4_index !== undefined && record.ch4_index !== null) return record.ch4_index;
  return record.mq4_adc;
}
function gasLabel() {
  return state.type === 'aggregated' ? 'CH₄ Index / MQ-4 ADC' : 'MQ-4 ADC';
}

function generateDemoData() {
  const now = Date.now();
  const nodes = {};
  const raw = [];
  const aggregated = [];
  NODE_IDS.forEach((nodeId, index) => {
    const nodeNumber = index + 1;
    const offline = nodeId === 'ESP4';
    const lastSeen = now - (offline ? 8 * 60_000 : (index * 1300));
    const baseTemp = 29 + index * 0.8;
    const baseMoisture = 52 + index * 3;
    const baseGas = 800 + index * 65;
    nodes[nodeId] = { last_seen: lastSeen, latest: null };
    for (let i = 143; i >= 0; i--) {
      const timestamp = now - i * 10 * 60_000;
      const wave = Math.sin((i + index * 7) / 9);
      const record = {
        node: nodeId, node_id: nodeNumber, record_id: `demo-${nodeId}-${i}`, record_type: 'raw', timestamp,
        sample_index: (143 - i) % 100 + 1,
        temperature: Number((baseTemp + wave * 1.7 + Math.cos(i / 15) * 0.5).toFixed(2)),
        moisture: Math.round(Math.min(100, Math.max(0, baseMoisture + wave * 8))),
        soil_adc: Math.round(3100 - (baseMoisture + wave * 8) * 22),
        mq4_adc: Math.round(baseGas + Math.sin(i / 6) * 170 + Math.cos(i / 17) * 70),
        temp_status: 'NORMAL', mq4_status: 'NORMAL',
      };
      raw.push(record);
    }
    for (let i = 9; i >= 0; i--) {
      const timestamp = now - i * 2.4 * 60 * 60_000;
      const wave = Math.sin((i + index * 2) / 2.4);
      aggregated.push({
        node: nodeId, node_id: nodeNumber, record_id: `demo-agg-${nodeId}-${i}`, record_type: 'aggregated', timestamp,
        temperature: Number((baseTemp + wave * 1.3).toFixed(2)), moisture: Math.round(baseMoisture + wave * 5),
        soil_adc: Math.round(3100 - baseMoisture * 22), mq4_adc: Math.round(baseGas + wave * 90), ch4_index: Math.round(42 + index * 5 + wave * 7),
        temp_status: 'NORMAL', compost_status: 'STABIL', sample_count: 100, daily_sample: (10 - i), sample_index: (10 - i),
      });
    }
    nodes[nodeId].latest = raw.filter((row) => row.node === nodeId).at(-1);
  });
  return { nodes, raw, aggregated };
}

const demoData = generateDemoData();
let demoRefreshCount = 0;
async function loadDemoData() {
  demoRefreshCount += 1;
  const records = state.type === 'raw' ? demoData.raw : demoData.aggregated;
  const cutoff = rangeHours() === null ? null : Date.now() - rangeHours() * 60 * 60_000;
  state.nodes = demoData.nodes;
  state.records = records.filter((row) => cutoff === null || row.timestamp >= cutoff);
  if (state.range === 'live') {
    NODE_IDS.forEach((nodeId) => { state.nodes[nodeId].last_seen = Date.now() - (nodeId === 'ESP4' ? 8 * 60_000 : 0); });
  }
}

async function loadData() {
  if (state.loading) return;
  state.loading = true;
  els.refreshBtn.disabled = true;
  els.refreshBtn.classList.add('is-loading');
  setConnection('loading', 'Memuat data...');
  try {
    if (state.demo) {
      await loadDemoData();
    } else {
      const result = await loadFirebaseDashboard({ nodeIds: NODE_IDS, type: state.type, rangeHours: rangeHours() });
      state.nodes = result.nodes;
      state.records = result.records;
    }
    hideNotice();
    setConnection(state.demo ? 'demo' : 'connected', state.demo ? 'Mode DEMO' : 'Firebase terhubung');
    renderAll();
  } catch (error) {
    console.error(error);
    setConnection('error', 'Gagal memuat');
    showNotice(`Gagal mengambil data Firebase: ${error.message || error}. Periksa konfigurasi, login, Firebase Rules, dan field timestamp.`, 'error');
    state.nodes = {};
    state.records = [];
    renderAll();
  } finally {
    state.loading = false;
    els.refreshBtn.disabled = false;
    els.refreshBtn.classList.remove('is-loading');
  }
}

function setConnection(status, text) {
  els.connectionPill.className = `connection-pill ${status}`;
  els.connectionText.textContent = text;
}

function renderSummary(records) {
  const online = NODE_IDS.filter(isOnline).length;
  els.onlineCount.textContent = `${online}/5`;
  els.onlineFoot.textContent = online === 5 ? 'Semua perangkat terhubung' : `${5 - online} perangkat tidak aktif / belum mengirim heartbeat`;
  els.dataCount.textContent = records.length.toLocaleString('id-ID');
  const latest = records.find((row) => row.timestamp) || null;
  els.lastUpdate.textContent = latest ? formatShortTime(latest.timestamp) : '—';
  els.lastUpdateFoot.textContent = latest ? `${latest.node} · ${formatDateTime(latest.timestamp)}` : 'Belum ada pembacaan';
  if (state.device === 'all') {
    els.selectedStatus.textContent = `${online} / 5 Online`;
    els.selectedStatusFoot.textContent = 'Ringkasan seluruh perangkat';
  } else {
    const onlineSelected = isOnline(state.device);
    els.selectedStatus.textContent = onlineSelected ? 'Online' : 'Offline';
    els.selectedStatusFoot.textContent = `Heartbeat: ${formatDateTime(getLastSeen(state.device))}`;
  }
}

function renderDevices() {
  els.deviceGrid.innerHTML = NODE_IDS.map((nodeId, index) => {
    const record = getLatestRecord(nodeId);
    const online = isOnline(nodeId);
    const selected = state.device === nodeId;
    const temp = record ? formatNumber(record.temperature, 1) : '—';
    const moisture = record ? formatNumber(record.moisture, 0) : '—';
    const mq4 = record ? formatNumber(record.mq4_adc, 0) : '—';
    return `<button class="device-card ${selected ? 'selected' : ''}" data-node="${nodeId}" type="button" aria-pressed="${selected}">
      <div class="device-card-top"><span class="device-icon">⌁</span><span class="device-index">NODE 0${index + 1}</span></div>
      <div class="device-title-row"><h3>${nodeId}</h3><span class="status-badge ${online ? 'online' : 'offline'}"><i></i>${online ? 'Online' : 'Offline'}</span></div>
      <div class="device-metrics"><div><span>Suhu</span><strong>${temp}<small>°C</small></strong></div><div><span>Kelembapan</span><strong>${moisture}<small>%</small></strong></div><div><span>MQ-4 ADC</span><strong>${mq4}</strong></div></div>
      <div class="device-last-seen">Last seen · ${formatDateTime(getLastSeen(nodeId))}</div>
    </button>`;
  }).join('');
  els.deviceGrid.querySelectorAll('[data-node]').forEach((button) => {
    button.addEventListener('click', () => {
      els.deviceSelect.value = button.dataset.node;
      state.device = button.dataset.node;
      renderAll();
    });
  });
}

function renderSensors() {
  const focusNode = getFocusNode();
  const record = getLatestRecord(focusNode);
  els.sensorFocusLabel.textContent = `Fokus: ${focusNode}`;
  els.sensorTemperature.textContent = record ? formatNumber(record.temperature, 2) : '—';
  els.sensorTemperatureFoot.textContent = record?.temp_status ? `Status sensor: ${record.temp_status}` : 'Belum ada pembacaan';
  els.sensorMoisture.textContent = record ? formatNumber(record.moisture, 0) : '—';
  els.moistureMeter.style.width = `${Math.max(0, Math.min(100, Number(record?.moisture) || 0))}%`;
  els.sensorMoistureFoot.textContent = record?.soil_adc !== undefined ? `Soil ADC: ${record.soil_adc}` : 'Nilai persentase dari firmware';
  const gas = gasValue(record);
  els.sensorGas.textContent = gas === null || gas === undefined ? '—' : formatNumber(gas, 0);
  const hasIndex = state.type === 'aggregated' && record?.ch4_index !== undefined;
  els.sensorGasUnit.textContent = hasIndex ? 'Index' : 'ADC';
  els.gasDescription.textContent = hasIndex ? 'Indeks gas dari data agregat' : 'Pembacaan ADC sensor MQ-4';
  els.sensorGasFoot.textContent = hasIndex ? `MQ-4 ADC: ${record.mq4_adc ?? '—'} · Bukan ppm` : 'Nilai ADC, bukan konsentrasi ppm';
}

function metricConfig() {
  if (state.metric === 'temperature') return { label: 'Suhu (°C)', key: 'temperature', color: '#3278e8' };
  if (state.metric === 'moisture') return { label: 'Kelembapan (%)', key: 'moisture', color: '#08a5b9' };
  return state.type === 'aggregated'
    ? { label: 'CH₄ Index', key: 'ch4_index', fallback: 'mq4_adc', color: '#8a50cf' }
    : { label: 'MQ-4 ADC', key: 'mq4_adc', color: '#8a50cf' };
}

function renderChart(records) {
  const config = metricConfig();
  const filtered = records.filter((row) => row.timestamp && (row[config.key] !== undefined || (config.fallback && row[config.fallback] !== undefined)));
  const grouped = state.device === 'all' ? NODE_IDS : [state.device];
  const datasets = grouped.map((nodeId, index) => {
    const rows = filtered.filter((row) => row.node === nodeId).sort((a, b) => a.timestamp - b.timestamp);
    const palette = ['#3478e8', '#0aa4b8', '#8b50cf', '#e19b36', '#269b70'];
    return {
      label: nodeId,
      data: rows.map((row) => ({ x: row.timestamp, y: Number(row[config.key] ?? row[config.fallback]) })),
      borderColor: palette[index], backgroundColor: palette[index], borderWidth: 2, pointRadius: rows.length > 80 ? 0 : 2,
      pointHoverRadius: 4, tension: 0.28, fill: false,
    };
  }).filter((dataset) => dataset.data.length);

  els.emptyChart.hidden = datasets.length > 0;
  els.historyChart.hidden = datasets.length === 0;
  els.chartSubtitle.textContent = `${config.label} · ${rangeLabel()} · ${state.device === 'all' ? 'Semua perangkat' : state.device}`;
  if (state.chart) state.chart.destroy();
  if (!datasets.length) return;
  state.chart = new Chart(els.historyChart, {
    type: 'line', data: { datasets },
    options: {
      responsive: true, maintainAspectRatio: false, parsing: false, interaction: { mode: 'nearest', intersect: false },
      plugins: { legend: { display: true, position: 'bottom', labels: { usePointStyle: true, boxWidth: 7, padding: 18 } }, tooltip: { callbacks: { title(items) { return items[0] ? formatDateTime(items[0].parsed.x) : ''; } } } },
      scales: {
        x: { type: 'linear', grid: { display: false }, ticks: { maxTicksLimit: 7, callback(value) { return formatShortTime(value); } } },
        y: { beginAtZero: false, grid: { color: '#edf1f7' }, title: { display: true, text: config.label } },
      },
    },
  });
}

function renderTable(records) {
  const columns = [
    ['timestamp', 'Waktu (WIB)'], ['node', 'Perangkat'], ['temperature', 'Suhu (°C)'], ['moisture', 'Kelembapan (%)'],
    ['soil_adc', 'Soil ADC'], ['mq4_adc', 'MQ-4 ADC'],
  ];
  if (state.type === 'aggregated') columns.push(['ch4_index', 'CH₄ Index'], ['compost_status', 'Status Kompos'], ['sample_count', 'Jumlah Sampel']);
  else columns.push(['sample_index', 'Sample Index'], ['temp_status', 'Status Suhu'], ['mq4_status', 'Status MQ-4']);
  els.logHead.innerHTML = `<tr>${columns.map(([, label]) => `<th>${label}</th>`).join('')}</tr>`;
  const shown = records.slice(0, TABLE_LIMIT);
  els.logBody.innerHTML = shown.length ? shown.map((row) => `<tr>${columns.map(([key]) => {
    let value = row[key];
    if (key === 'timestamp') value = formatDateTime(value);
    else if (key === 'temperature') value = value === undefined ? '—' : formatNumber(value, 2);
    else if (key === 'moisture') value = value === undefined ? '—' : formatNumber(value, 0);
    else if (value === undefined || value === null || value === '') value = '—';
    return `<td>${escapeHtml(value)}</td>`;
  }).join('')}</tr>`).join('') : `<tr><td class="empty-cell" colspan="${columns.length}">Belum ada log untuk filter ini.</td></tr>`;
  els.recordCount.textContent = `${records.length.toLocaleString('id-ID')} rekaman`;
  els.tableFoot.textContent = records.length > TABLE_LIMIT
    ? `Menampilkan ${TABLE_LIMIT} dari ${records.length.toLocaleString('id-ID')} rekaman. Export CSV mengunduh seluruh hasil filter.`
    : `Menampilkan ${records.length.toLocaleString('id-ID')} rekaman`;
}

function renderInfo(records) {
  els.infoType.textContent = state.type === 'raw' ? 'Data mentah (Raw)' : 'Data agregat';
  els.infoRange.textContent = rangeLabel();
  els.infoDevice.textContent = state.device === 'all' ? 'Semua perangkat' : state.device;
  els.infoRecords.textContent = records.length.toLocaleString('id-ID');
}

function renderAll() {
  const records = getFilteredRecords();
  renderSummary(records);
  renderDevices();
  renderSensors();
  renderChart(records);
  renderTable(records);
  renderInfo(records);
}

function csvCell(value) {
  const text = value === undefined || value === null ? '' : String(value);
  return `"${text.replace(/"/g, '""')}"`;
}
function exportCsv() {
  const records = getFilteredRecords();
  if (!records.length) {
    showNotice('Tidak ada data untuk diekspor. Pastikan data sudah tersedia atau ubah filter.', 'warning');
    return;
  }
  const headers = [
    'timestamp_wib', 'device', 'record_type', 'node_id', 'temperature_c', 'moisture_percent',
    'soil_adc', 'mq4_adc', 'ch4_index', 'temp_status', 'mq4_status', 'compost_status',
    'sample_count', 'daily_sample', 'sample_index', 'record_id',
  ];
  const rows = records.map((row) => [
    row.timestamp ? formatDateTime(row.timestamp) : '', row.node, row.record_type, row.node_id,
    row.temperature, row.moisture, row.soil_adc, row.mq4_adc, row.ch4_index,
    row.temp_status, row.mq4_status, row.compost_status, row.sample_count,
    row.daily_sample, row.sample_index, row.record_id,
  ]);
  const csv = '\uFEFF' + [headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  const rangeName = state.range === 'all' ? 'semua-waktu' : state.range === 'live' ? 'live-6-jam' : `${state.range}-jam`;
  const deviceName = state.device === 'all' ? 'semua-node' : state.device.toLowerCase();
  anchor.href = url;
  anchor.download = `eco-bottle-simulator-${deviceName}-${state.type}-${rangeName}-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
  showNotice(`CSV berhasil disiapkan: ${records.length.toLocaleString('id-ID')} rekaman diekspor.`, 'success');
}

function updateDate() {
  els.currentDate.textContent = new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' }).format(new Date());
}
function configureLiveRefresh() {
  if (state.refreshTimer) clearInterval(state.refreshTimer);
  state.refreshTimer = null;
  if (state.range === 'live') state.refreshTimer = setInterval(loadData, 10_000);
}

function bindUi() {
  els.refreshBtn.addEventListener('click', loadData);
  els.exportBtn.addEventListener('click', exportCsv);
  els.tableExportBtn.addEventListener('click', exportCsv);
  els.deviceSelect.addEventListener('change', () => { state.device = els.deviceSelect.value; renderAll(); });
  els.rangeSelect.addEventListener('change', async () => { state.range = els.rangeSelect.value; configureLiveRefresh(); await loadData(); });
  els.typeSelect.addEventListener('change', async () => { state.type = els.typeSelect.value; await loadData(); });
  els.metricTabs.querySelectorAll('button').forEach((button) => button.addEventListener('click', () => {
    state.metric = button.dataset.metric;
    els.metricTabs.querySelectorAll('button').forEach((item) => item.classList.toggle('active', item === button));
    renderChart(getFilteredRecords());
  }));
  els.loginForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    els.authError.hidden = true;
    els.loginButton.disabled = true;
    els.loginButton.textContent = 'Memproses...';
    try {
      await loginWithEmail(els.loginEmail.value.trim(), els.loginPassword.value);
    } catch (error) {
      els.authError.textContent = error.message || 'Login gagal. Periksa email dan password.';
      els.authError.hidden = false;
    } finally {
      els.loginButton.disabled = false;
      els.loginButton.textContent = 'Masuk';
    }
  });
  els.logoutBtn.addEventListener('click', async () => { await logout(); });
}

function startDashboard() {
  els.authOverlay.hidden = true;
  els.logoutBtn.hidden = state.demo || !authRequired;
  updateDate();
  if (state.demo) {
    showNotice('Mode DEMO aktif. Data yang terlihat adalah data simulasi; isi file .env dengan konfigurasi Firebase untuk membaca data perangkat sebenarnya.', 'warning');
    setConnection('demo', 'Mode DEMO');
  } else {
    hideNotice();
    setConnection('connected', 'Firebase terhubung');
  }
  loadData();
  configureLiveRefresh();
}

bindUi();
updateDate();
if (firebaseConfigured && authRequired) {
  setConnection('loading', 'Menunggu login...');
  els.authOverlay.hidden = false;
  watchAuth((user) => {
    if (user) {
      startDashboard();
    } else {
      if (state.refreshTimer) clearInterval(state.refreshTimer);
      els.authOverlay.hidden = false;
      els.logoutBtn.hidden = true;
      setConnection('disconnected', 'Belum login');
    }
  });
} else {
  startDashboard();
}
