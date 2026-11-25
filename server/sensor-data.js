export const NODE_IDS = ['ESP1', 'ESP2', 'ESP3', 'ESP4', 'ESP5'];
const NUM = ['sample_index','temperature','moisture','soil_adc','mq4_adc','ch4_index','sample_count','daily_sample'];
const STR = ['temp_status','mq4_status','compost_status'];
export function sensorFields(row) {
  const result = {};
  for (const key of NUM) if (typeof row?.[key] === 'number' && Number.isFinite(row[key])) result[key] = row[key];
  for (const key of STR) if (typeof row?.[key] === 'string' && row[key].length <= 100) result[key] = row[key];
  return result;
}
export function validTime(value, now = Date.now()) {
  return Number.isSafeInteger(value) && value >= 1577836800000 && value <= now + 60000;
}
export function parseIngest(body, now = Date.now()) {
  if (!body || typeof body !== 'object' || !Number.isInteger(body.node_id) || body.node_id < 1 || body.node_id > 5) return null;
  const { type, event_id } = body;
  if (!['raw','aggregated'].includes(type) || typeof event_id !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(event_id)) return null;
  const data = sensorFields(body);
  if (!['sample_index','temperature','moisture','soil_adc','mq4_adc'].every(k => Object.hasOwn(data,k))) return null;
  if (type === 'aggregated' && !['ch4_index','sample_count','daily_sample'].every(k => Object.hasOwn(data,k))) return null;
  const timestamp = validTime(body.timestamp,now) ? body.timestamp : now;
  return { node: `ESP${body.node_id}`, type, event_id, row: {...data, node_id: body.node_id, timestamp} };
}
export function parseMqtt(topic, payload, prefix, now = Date.now()) {
  if (!topic.startsWith(prefix + '/')) return null;
  const [node, type, ...extra] = topic.slice(prefix.length+1).split('/');
  if (extra.length || !NODE_IDS.includes(node) || !['heartbeat','raw'].includes(type)) return null;
  try {
    const row = JSON.parse(payload.toString());
    if (row.node_id !== Number(node.slice(3)) || !validTime(row.timestamp, now)) return null;
    if (type === 'raw' && !['temperature','moisture','mq4_adc'].every(k => typeof row[k] === 'number' && Number.isFinite(row[k]))) return null;
    return {node, type, timestamp: row.timestamp, data: {...sensorFields(row), timestamp: row.timestamp}};
  } catch { return null; }
}
