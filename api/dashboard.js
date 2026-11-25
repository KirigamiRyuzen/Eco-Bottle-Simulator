import { readMqttSnapshot } from '../server/emqx.js';
import { getAdmin, setCorsAndSecurity } from '../server/firebase-admin.js';

const NODE_IDS = ['ESP1', 'ESP2', 'ESP3', 'ESP4', 'ESP5'];
function toTimestamp(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const numeric = Number(value);
    if (Number.isFinite(numeric) && numeric > 0) return numeric;
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? null : parsed;
  }
  return null;
}
function normalizeRecord(nodeId, recordId, value, type) {
  const row = value && typeof value === 'object' ? value : {};
  // API publik: hanya kirim field sensor yang dipakai dashboard.
  const fields = ['sample_index', 'temperature', 'moisture', 'soil_adc', 'mq4_adc',
    'temp_status', 'mq4_status', 'ch4_index', 'compost_status', 'sample_count', 'daily_sample'];
  const sensorData = Object.fromEntries(fields.filter((key) => Object.hasOwn(row, key) &&
    (row[key] === null || ['string', 'number', 'boolean'].includes(typeof row[key])))
    .map((key) => [key, row[key]]));
  return {
    ...sensorData,
    node: nodeId,
    record_id: recordId,
    node_id: Number(nodeId.replace('ESP', '')),
    record_type: type,
    timestamp: toTimestamp(row.timestamp ?? row.server_timestamp ?? row.created_at ?? row.time),
  };
}

export default async function handler(req, res) {
  setCorsAndSecurity(res);
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method tidak diizinkan.' });
  try {
    const requestedNodes = String(req.query.nodes || 'ESP1,ESP2,ESP3,ESP4,ESP5').split(',');
    const nodeIds = requestedNodes.filter((id) => NODE_IDS.includes(id));
    const type = req.query.type === 'aggregated' ? 'aggregated' : 'raw';
    const rawHours = req.query.rangeHours;
    const rangeHours = rawHours === 'all' ? null : Number(rawHours);
    if (!nodeIds.length) return res.status(400).json({ error: 'Pilih perangkat yang valid.' });
    if (rangeHours !== null && (!Number.isFinite(rangeHours) || rangeHours < 1 || rangeHours > 24 * 3650)) {
      return res.status(400).json({ error: 'Rentang waktu tidak valid.' });
    }

    const db = getAdmin().database();
    const mqttPromise = readMqttSnapshot(nodeIds);
    const nodesSnapshot = await db.ref('nodes').get();
    const nodesValue = nodesSnapshot.val() || {};
    const nodes = {};
    for (const nodeId of nodeIds) {
      const node = nodesValue[nodeId] || {};
      nodes[nodeId] = {
        last_seen: toTimestamp(node.last_seen),
        latest: node.latest && typeof node.latest === 'object'
          ? normalizeRecord(nodeId, 'latest', node.latest, 'raw') : null,
      };
    }

    const cutoff = rangeHours === null ? null : Date.now() - rangeHours * 60 * 60 * 1000;
    const path = type === 'raw' ? 'raw' : 'aggregated';
    const recordsByNode = await Promise.all(nodeIds.map(async (nodeId) => {
      let query = db.ref(`${path}/${nodeId}`);
      if (cutoff !== null) query = query.orderByChild('timestamp').startAt(cutoff);
      const snapshot = await query.get();
      const value = snapshot.val() || {};
      return Object.entries(value).map(([recordId, row]) => normalizeRecord(nodeId, recordId, row, type));
    }));
    const mqtt = await mqttPromise;
    for (const nodeId of nodeIds) {
      const live = mqtt.nodes[nodeId];
      if (mqtt.status === 'connected') {
        // Status online hanya mengikuti heartbeat EMQX ketika broker tersedia.
        nodes[nodeId].last_seen = live?.last_seen ?? null;
      }
      if (live?.latest && (!nodes[nodeId].latest || live.latest.timestamp >= nodes[nodeId].latest.timestamp)) {
        nodes[nodeId].latest = normalizeRecord(nodeId, 'mqtt-latest', live.latest, 'raw');
      }
    }
    return res.status(200).json({ nodes, mqttStatus: mqtt.status, records: recordsByNode.flat().sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0)) });
  } catch (error) {
    console.error('Dashboard API error:', error.message);
    return res.status(500).json({ error: 'Gagal mengambil data Firebase. Periksa konfigurasi server dan struktur database.' });
  }
}
