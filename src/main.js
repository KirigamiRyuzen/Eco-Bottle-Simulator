
import { gasValue, gasDisplay, csvCell } from './display-data.js';
import Chart from 'chart.js/auto';
import { loadFirebaseDashboard } from './firebase.js';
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
  requestVersion: 0,
  mqttStatus: 'loading',
  chart: null,
  refreshTimer: null
};

const $ = id => document.getElementById(id);

const els = {
  connectionPill: $('connectionPill'),
  connectionText: $('connectionText'),
  refreshBtn: $('refreshBtn'),
  exportBtn: $('exportBtn'),
  tableExportBtn: $('tableExportBtn'),
  notice: $('notice'),
  currentDate: $('currentDate'),
  deviceSelect: $('deviceSelect'),
  rangeSelect: $('rangeSelect'),
  typeSelect: $('typeSelect'),
  onlineCount: $('onlineCount'),
  onlineFoot: $('onlineFoot'),
  dataCount: $('dataCount'),
  lastUpdate: $('lastUpdate'),
  lastUpdateFoot: $('lastUpdateFoot'),
  selectedStatus: $('selectedStatus'),
  selectedStatusFoot: $('selectedStatusFoot'),
  deviceGrid: $('deviceGrid'),
  sensorFocusLabel: $('sensorFocusLabel'),
  sensorTemperature: $('sensorTemperature'),
  sensorTemperatureFoot: $('sensorTemperatureFoot'),
  sensorMoisture: $('sensorMoisture'),
  sensorMoistureFoot: $('sensorMoistureFoot'),
  moistureMeter: $('moistureMeter'),
  sensorGas: $('sensorGas'),
  sensorGasUnit: $('sensorGasUnit'),
  gasDescription: $('gasDescription'),
  sensorGasFoot: $('sensorGasFoot'),
  metricTabs: $('metricTabs'),
  historyChart: $('historyChart'),
  emptyChart: $('emptyChart'),
  chartSubtitle: $('chartSubtitle'),
  infoType: $('infoType'),
  infoRange: $('infoRange'),
  infoDevice: $('infoDevice'),
  infoRecords: $('infoRecords'),
  logHead: $('logHead'),
  logBody: $('logBody'),
  recordCount: $('recordCount'),
  tableFoot: $('tableFoot')
};

function showNotice(message, kind = 'info') {
  els.notice.textContent = message;
  els.notice.className = `notice ${kind}`;
  els.notice.hidden = false;
}

function hideNotice() {
  els.notice.hidden = true;
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[char]));
}

function formatNumber(value, digits = 1) {
  if (value === null || value === undefined || value === '')
    return '—';

  const number = Number(value);

  return Number.isFinite(number)
    ? number.toLocaleString('id-ID', {
        maximumFractionDigits: digits,
        minimumFractionDigits: digits
      })
    : '—';
}

function toMillis(value) {
  if (typeof value === 'number' && Number.isFinite(value))
    return value;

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
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    ...options
  }).format(new Date(millis));
}

function formatShortTime(value) {
  const millis = toMillis(value);
  if (!millis) return '—';

  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    minute: '2-digit'
  }).format(new Date(millis));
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
    .filter(record =>
      state.device === 'all' || record.node === state.device
    )
    .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
}

function getLatestRecord(nodeId) {
  const meta = state.nodes[nodeId];

  if (state.range === 'live' &&
      state.type === 'raw' &&
      meta?.latest &&
      meta.latest.timestamp)
    return meta.latest;

  return state.records
    .filter(record => record.node === nodeId)
    .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0))[0] || null;
}

function getLastSeen(nodeId) {
  const meta = state.nodes[nodeId] || {};
  const latest = getLatestRecord(nodeId);

  return state.mqttStatus === 'connected'
    ? (meta.last_seen ?? null)
    : (meta.last_seen || latest?.timestamp || null);
}

function isOnline(nodeId) {
  const lastSeen = getLastSeen(nodeId);

  return state.mqttStatus === 'connected' &&
    Boolean(lastSeen && Date.now() - lastSeen <= ONLINE_TIMEOUT_MS);
}

function getFocusNode() {
  if (state.device !== 'all') return state.device;

  return [...NODE_IDS].sort(
    (a, b) => (getLastSeen(b) || 0) - (getLastSeen(a) || 0)
  )[0];
}

// DIUBAH: Status estimasi tetap muncul bersama angka CH4.
const gasStatus = {
  WARMUP: 'Pemanasan sensor',
  UNCALIBRATED: 'Perlu kalibrasi',
  INVALID: 'ADC tidak valid',
  BELOW_RANGE: 'Ekstrapolasi di bawah 300 ppm',
  ABOVE_RANGE: 'Ekstrapolasi di atas 10.000 ppm',
  ESTIMATE: 'Estimasi CH₄',
  PARTIAL_RANGE: 'Estimasi dari sebagian sampel',
  MIXED_RANGE: 'Status sampel beragam; dapat mencakup ekstrapolasi'
};

async function loadData() {
  const version = ++state.requestVersion;
  state.loading = true;
  els.refreshBtn.disabled = true;
  els.exportBtn.disabled = true;
  els.tableExportBtn.disabled = true;
  els.refreshBtn.classList.add('is-loading');

  setConnection('loading', 'Memuat data...');

  try {
    const result = await loadFirebaseDashboard({
      nodeIds: NODE_IDS,
      type: state.type,
      rangeHours: rangeHours()
    });

    if (version !== state.requestVersion) return;

    state.nodes = result.nodes;
    state.records = result.records;
    state.mqttStatus = result.mqttStatus;

    hideNotice();

    setConnection(
      'connected',
      state.mqttStatus === 'connected'
        ? 'EMQX + Firebase'
        : 'Firebase saja'
    );

    if (state.mqttStatus !== 'connected')
      showNotice(
        'EMQX belum terhubung. Riwayat Firebase tersedia; status online tidak dapat dipastikan.',
        'warning'
      );

    renderAll();

  } catch (error) {
    if (version !== state.requestVersion) return;

    console.error(error);
    setConnection('error', 'Gagal memuat');

    showNotice(
      `Gagal mengambil data: ${error.message || error}. Periksa konfigurasi Vercel dan Firebase.`,
      'error'
    );

    state.nodes = {};
    state.records = [];
    state.mqttStatus = 'error';
    renderAll();

  } finally {
    if (version === state.requestVersion) {
      state.loading = false;
      els.refreshBtn.disabled = false;
      els.exportBtn.disabled = false;
      els.tableExportBtn.disabled = false;
      els.refreshBtn.classList.remove('is-loading');
    }
  }
}

function setConnection(status, text) {
  els.connectionPill.className = `connection-pill ${status}`;
  els.connectionText.textContent = text;
}

function renderSummary(records) {
  const online = NODE_IDS.filter(isOnline).length;

  els.onlineCount.textContent =
    state.mqttStatus === 'connected' ? `${online}/5` : '—';

  els.onlineFoot.textContent =
    state.mqttStatus !== 'connected'
      ? 'Heartbeat tidak tersedia'
      : online === 5
        ? 'Semua perangkat terhubung'
        : `${5 - online} perangkat tidak aktif / belum mengirim heartbeat`;

  els.dataCount.textContent =
    records.length.toLocaleString('id-ID');

  const latest = records.find(row => row.timestamp) || null;

  els.lastUpdate.textContent =
    latest ? formatShortTime(latest.timestamp) : '—';

  els.lastUpdateFoot.textContent =
    latest
      ? `${latest.node} · ${formatDateTime(latest.timestamp)}`
      : 'Belum ada pembacaan';

  if (state.device === 'all') {
    els.selectedStatus.textContent =
      state.mqttStatus === 'connected'
        ? `${online} / 5 Online`
        : 'Tidak diketahui';

    els.selectedStatusFoot.textContent =
      'Ringkasan seluruh perangkat';
  } else {
    els.selectedStatus.textContent =
      state.mqttStatus !== 'connected'
        ? 'Tidak diketahui'
        : isOnline(state.device) ? 'Online' : 'Offline';

    els.selectedStatusFoot.textContent =
      `Heartbeat: ${formatDateTime(getLastSeen(state.device))}`;
  }
}

function relativeValue(record) {
  const v = record?.ch4_relative_index;
  return typeof v === 'number' &&
    Number.isFinite(v) && v > 0 ? v : null;
}

function relativeDisplay(record) {
  return formatNumber(relativeValue(record), 1);
}

// DIUBAH: CH4 numerik pada kartu setiap perangkat.
function renderDevices() {
  els.deviceGrid.innerHTML = NODE_IDS.map((nodeId, index) => {
    const record = getLatestRecord(nodeId);
    const online = isOnline(nodeId);
    const selected = state.device === nodeId;

    const temp = record
      ? formatNumber(record.temperature, 1) : '—';

    const moisture = record
      ? formatNumber(record.moisture, 0) : '—';

    const mq4 = gasDisplay(record);

    return `
      <button class="device-card ${selected ? 'selected' : ''}"
        data-node="${nodeId}" type="button"
        aria-pressed="${selected}">

        <div class="device-card-top">
          <span class="device-icon">⌁</span>
          <span class="device-index">NODE 0${index + 1}</span>
        </div>

        <div class="device-title-row">
          <h3>${nodeId}</h3>
          <span class="status-badge ${online ? 'online' : 'offline'}">
            <i></i>
            ${state.mqttStatus !== 'connected'
              ? 'Unknown'
              : online ? 'Online' : 'Offline'}
          </span>
        </div>

        <div class="device-metrics">
          <div>
            <span>Suhu</span>
            <strong>${temp}<small>°C</small></strong>
          </div>
          <div>
            <span>Kelembapan</span>
            <strong>${moisture}<small>%</small></strong>
          </div>
          <div>
            <span>CH₄ model</span>
            <strong>${escapeHtml(mq4)}<small> ppm</small></strong>
          </div>
        </div>

        <div class="device-last-seen">
          Last seen · ${formatDateTime(getLastSeen(nodeId))}
        </div>
      </button>`;
  }).join('');

  els.deviceGrid.querySelectorAll('[data-node]').forEach(button => {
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

  els.sensorTemperature.textContent =
    record ? formatNumber(record.temperature, 2) : '—';

  els.sensorTemperatureFoot.textContent =
    record?.temp_status
      ? `Status sensor: ${record.temp_status}`
      : 'Belum ada pembacaan';

  els.sensorMoisture.textContent =
    record ? formatNumber(record.moisture, 0) : '—';

  els.moistureMeter.style.width =
    `${Math.max(0, Math.min(100, Number(record?.moisture) || 0))}%`;

  els.sensorMoistureFoot.textContent =
    record?.soil_adc !== undefined
      ? `Soil ADC: ${record.soil_adc}`
      : 'Nilai persentase dari firmware';

  // DIUBAH: Nilai CH4 menjadi angka utama.
  els.sensorGas.textContent = gasDisplay(record);
  els.sensorGasUnit.textContent = 'ppm';
  els.gasDescription.textContent =
    'Estimasi model MQ-4 (bukan pengukuran terkalibrasi)';

  els.sensorGasFoot.textContent =
    `MQ-4 Index: ${relativeDisplay(record)} · ${
      gasStatus[record?.ch4_status] || 'Belum ada data'
    }`;
}

function metricConfig() {
  if (state.metric === 'temperature')
    return {
      label: 'Suhu (°C)',
      key: 'temperature',
      color: '#3278e8'
    };

  if (state.metric === 'moisture')
    return {
      label: 'Kelembapan (%)',
      key: 'moisture',
      color: '#08a5b9'
    };

  if (state.metric === 'relative')
    return {
      label: 'Indeks respons MQ-4 (baseline 100)',
      key: 'ch4_relative_index',
      color: '#8a50cf'
    };

  if (state.metric === 'adc')
    return {
      label: 'MQ-4 ADC (mentah)',
      key: 'mq4_adc',
      color: '#8a50cf'
    };

  return {
    label: 'Estimasi model CH₄ (ppm)',
    key: 'ch4_ppm',
    color: '#8a50cf'
  };
}

// GRAFIK PERBANDINGAN
function renderChart(records) {
  const config = metricConfig();

  const value = row => {
    if (config.key === 'ch4_ppm') return gasValue(row);
    if (config.key === 'ch4_relative_index')
      return relativeValue(row);

    return typeof row[config.key] === 'number' &&
      Number.isFinite(row[config.key])
      ? row[config.key] : null;
  };

  const filtered = records.filter(row => row.timestamp);
  const grouped = state.device === 'all'
    ? NODE_IDS : [state.device];

  const palette = [
    '#3478e8', '#0aa4b8', '#8b50cf', '#e19b36', '#269b70'
  ];

  const datasets = grouped.map((nodeId, index) => {
    const rows = filtered
      .filter(row => row.node === nodeId)
      .sort((a, b) => a.timestamp - b.timestamp);

    return {
      label: nodeId,
      data: rows.map(row => ({
        x: row.timestamp,
        y: value(row)
      })),
      borderColor: palette[index],
      backgroundColor: palette[index],
      borderWidth: 2,
      pointRadius: rows.length > 80 ? 0 : 2,
      pointHoverRadius: 4,
      tension: 0.28,
      fill: false,
      spanGaps: false
    };
  }).filter(dataset =>
    dataset.data.some(point => point.y !== null)
  );

  els.emptyChart.textContent =
    config.key === 'ch4_ppm'
      ? 'Belum ada angka estimasi CH₄ untuk filter ini.'
      : 'Belum ada data untuk ditampilkan.';

  els.emptyChart.hidden = datasets.length > 0;
  els.historyChart.hidden = datasets.length === 0;

  els.chartSubtitle.textContent =
    `${config.label} · ${rangeLabel()} · ${
      state.device === 'all' ? 'Semua perangkat' : state.device
    }`;

  if (state.chart) state.chart.destroy();
  if (!datasets.length) return;

  state.chart = new Chart(els.historyChart, {
    type: 'line',
    data: { datasets },

    options: {
      responsive: true,
      maintainAspectRatio: false,
      parsing: false,

      interaction: {
        mode: 'nearest',
        intersect: false
      },

      plugins: {
        legend: {
          display: true,
          position: 'bottom',
          labels: {
            usePointStyle: true,
            boxWidth: 7,
            padding: 18
          }
        },

        tooltip: {
          callbacks: {
            title(items) {
              return items[0]
                ? formatDateTime(items[0].parsed.x)
                : '';
            },

            afterLabel(item) {
              if (config.key !== 'ch4_ppm') return '';

              const row = filtered.find(r =>
                r.node === item.dataset.label &&
                r.timestamp === item.parsed.x
              );

              return gasStatus[row?.ch4_status] || '';
            }
          }
        }
      },

      scales: {
        x: {
          type: 'linear',
          grid: { display: false },
          ticks: {
            maxTicksLimit: 7,
            callback(value) {
              return formatShortTime(value);
            }
          }
        },

        y: {
          beginAtZero: false,
          grid: { color: '#edf1f7' },
          title: {
            display: true,
            text: config.label
          }
        }
      }
    }
  });
}

function renderTable(records) {
  const columns = [
    ['timestamp', 'Waktu (WIB)'],
    ['node', 'Perangkat'],
    ['temperature', 'Suhu (°C)'],
    ['moisture', 'Kelembapan (%)'],
    ['soil_adc', 'Soil ADC'],
    ['mq4_adc', 'MQ-4 ADC'],
    ['ch4_ppm', 'CH₄ estimasi (ppm)'],
    ['ch4_relative_index', 'MQ-4 Index'],
    ['ch4_status', 'Status CH₄']
  ];

  if (state.type === 'aggregated') {
    columns.push(
      ['ch4_index', 'ADC agregat (legacy)'],
      ['compost_status', 'Status agregat CH₄'],
      ['sample_count', 'Jumlah Sampel'],
      ['ch4_valid_count', 'Sampel CH₄ numerik'],
      ['ch4_relative_valid_count', 'Sampel indeks valid']
    );
  } else {
    columns.push(
      ['sample_index', 'Sample Index'],
      ['temp_status', 'Status Suhu'],
      ['mq4_status', 'Status MQ-4']
    );
  }

  els.logHead.innerHTML =
    `<tr>${columns.map(([, label]) =>
      `<th>${label}</th>`
    ).join('')}</tr>`;

  const shown = records.slice(0, TABLE_LIMIT);

  els.logBody.innerHTML = shown.length
    ? shown.map(row =>
        `<tr>${columns.map(([key]) => {
          let value = row[key];

          if (key === 'timestamp')
            value = formatDateTime(value);
          else if (key === 'ch4_ppm')
            value = gasDisplay(row);
          else if (key === 'ch4_relative_index')
            value = relativeDisplay(row);
          else if (key === 'temperature')
            value = value === undefined
              ? '—' : formatNumber(value, 2);
          else if (key === 'moisture')
            value = value === undefined
              ? '—' : formatNumber(value, 0);
          else if (value === undefined ||
                   value === null || value === '')
            value = '—';

          return `<td>${escapeHtml(value)}</td>`;
        }).join('')}</tr>`
      ).join('')
    : `<tr>
        <td class="empty-cell" colspan="${columns.length}">
          Belum ada log untuk filter ini.
        </td>
       </tr>`;

  els.recordCount.textContent =
    `${records.length.toLocaleString('id-ID')} rekaman`;

  els.tableFoot.textContent =
    records.length > TABLE_LIMIT
      ? `Menampilkan ${TABLE_LIMIT} dari ${records.length.toLocaleString('id-ID')} rekaman. Export CSV mengunduh seluruh hasil filter.`
      : `Menampilkan ${records.length.toLocaleString('id-ID')} rekaman`;
}

function renderInfo(records) {
  els.infoType.textContent =
    state.type === 'raw' ? 'Data mentah (Raw)' : 'Data agregat';

  els.infoRange.textContent = rangeLabel();

  els.infoDevice.textContent =
    state.device === 'all' ? 'Semua perangkat' : state.device;

  els.infoRecords.textContent =
    records.length.toLocaleString('id-ID');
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

// EXPORT CSV
function exportCsv() {
  if (state.loading) return;

  const records = getFilteredRecords();

  if (!records.length) {
    showNotice(
      'Tidak ada data untuk diekspor. Pastikan data sudah tersedia atau ubah filter.',
      'warning'
    );
    return;
  }

  const headers = [
    'timestamp_wib',
    'device',
    'record_type',
    'node_id',
    'temperature_c',
    'moisture_percent',
    'soil_adc',
    'mq4_adc',
    'mq4_adc_mv',
    'ch4_ppm',
    'ch4_relative_index',
    'ch4_relative_valid_count',
    'ch4_status',
    'ch4_valid_count',
    'ch4_index',
    'temp_status',
    'mq4_status',
    'compost_status',
    'sample_count',
    'daily_sample',
    'sample_index',
    'record_id'
  ];

  const rows = records.map(row => [
    row.timestamp ? formatDateTime(row.timestamp) : '',
    row.node,
    row.record_type,
    row.node_id,
    row.temperature,
    row.moisture,
    row.soil_adc,
    row.mq4_adc,
    row.mq4_adc_mv,
    gasValue(row),
    relativeValue(row),
    row.ch4_relative_valid_count,
    row.ch4_status,
    row.ch4_valid_count,
    row.ch4_index,
    row.temp_status,
    row.mq4_status,
    row.compost_status,
    row.sample_count,
    row.daily_sample,
    row.sample_index,
    row.record_id
  ]);

  const csv = '\uFEFF' + [headers, ...rows]
    .map(row => row.map(csvCell).join(','))
    .join('\r\n');

  const blob = new Blob([csv], {
    type: 'text/csv;charset=utf-8;'
  });

  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');

  const rangeName =
    state.range === 'all'
      ? 'semua-waktu'
      : state.range === 'live'
        ? 'live-6-jam'
        : `${state.range}-jam`;

  const deviceName =
    state.device === 'all'
      ? 'semua-node'
      : state.device.toLowerCase();

  anchor.href = url;
  anchor.download =
    `eco-bottle-simulator-${deviceName}-${state.type}-${rangeName}-${new Date().toISOString().slice(0, 10)}.csv`;

  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);

  showNotice(
    `CSV berhasil disiapkan: ${records.length.toLocaleString('id-ID')} rekaman diekspor.`,
    'success'
  );
}

function updateDate() {
  els.currentDate.textContent =
    new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      weekday: 'long',
      day: '2-digit',
      month: 'long',
      year: 'numeric'
    }).format(new Date());
}

// REFRESH LIVE 5 DETIK
function configureLiveRefresh() {
  if (state.refreshTimer)
    clearInterval(state.refreshTimer);

  state.refreshTimer = null;

  if (state.range === 'live') {
    state.refreshTimer = setInterval(() => {
      if (!state.loading) loadData();
    }, 5000);
  }
}

function bindUi() {
  els.refreshBtn.addEventListener('click', loadData);
  els.exportBtn.addEventListener('click', exportCsv);
  els.tableExportBtn.addEventListener('click', exportCsv);

  els.deviceSelect.addEventListener('change', () => {
    state.device = els.deviceSelect.value;
    renderAll();
  });

  els.rangeSelect.addEventListener('change', async () => {
    state.range = els.rangeSelect.value;
    configureLiveRefresh();
    await loadData();
  });

  els.typeSelect.addEventListener('change', async () => {
    state.type = els.typeSelect.value;
    await loadData();
  });

  els.metricTabs.querySelectorAll('button').forEach(button => {
    button.addEventListener('click', () => {
      state.metric = button.dataset.metric;

      els.metricTabs.querySelectorAll('button').forEach(item => {
        item.classList.toggle('active', item === button);
      });

      renderChart(getFilteredRecords());
    });
  });
}

function startDashboard() {
  updateDate();
  setConnection('loading', 'Memeriksa EMQX & Firebase...');
  loadData();
  configureLiveRefresh();
}

bindUi();
startDashboard();
