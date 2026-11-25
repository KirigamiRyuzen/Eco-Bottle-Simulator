import { getAdmin, requireUser, setCorsAndSecurity } from '../server/firebase-admin.js';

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
  return {
    ...row,
    node: nodeId,
    record_id: recordId,
    node_id: row.node_id ?? Number(nodeId.replace('ESP', '')),
    record_type: type,
    timestamp: toTimestamp(row.timestamp ?? row.server_timestamp ?? row.created_at ?? row.time),
  };
}

export default async function handler(req, res) {
  setCorsAndSecurity(res);
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method tidak diizinkan.' });
  const user = await requireUser(req, res);
  if (!user) return;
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
    return res.status(200).json({ nodes, records: recordsByNode.flat().sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0)) });
  } catch (error) {
    console.error('Dashboard API error:', error.message);
    return res.status(500).json({ error: 'Gagal mengambil data Firebase. Periksa konfigurasi server dan struktur database.' });
  }
}
