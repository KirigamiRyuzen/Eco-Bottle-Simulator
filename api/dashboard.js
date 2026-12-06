import { readMqttSnapshot } from '../server/emqx.js';
import { getAdmin, setCorsAndSecurity } from '../server/firebase-admin.js';

import { NODE_IDS, normalizeRecord, validTime } from '../server/sensor-data.js';

export default async function handler(req, res) {
  setCorsAndSecurity(res);
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method tidak diizinkan.' });
  try {
    const requestedNodes = String(req.query.nodes || 'ESP1,ESP2,ESP3,ESP4,ESP5').split(',');
    const nodeIds = [...new Set(requestedNodes.filter((id) => NODE_IDS.includes(id)))];
    const type = req.query.type === 'aggregated' ? 'aggregated' : 'raw';
    const rawHours = req.query.rangeHours ?? '6';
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
        last_seen: validTime(node.last_seen) ? node.last_seen : null,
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
      return Object.entries(value).map(([recordId, row]) => normalizeRecord(nodeId, recordId, row, type)).filter(row => row.timestamp !== null);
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
