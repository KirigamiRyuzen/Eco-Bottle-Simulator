
export const NODE_IDS = ['ESP1', 'ESP2', 'ESP3', 'ESP4', 'ESP5'];

// DIUBAH: Tambahkan indeks relatif MQ-4.
const NUM = [
  'sample_index', 'temperature', 'moisture',
  'soil_adc', 'mq4_adc', 'ch4_index',
  'sample_count', 'daily_sample', 'mq4_adc_mv',
  'ch4_ppm', 'ch4_valid_count',
  'ch4_relative_index', 'ch4_relative_valid_count'
];

const STR = [
  'temp_status', 'mq4_status',
  'compost_status', 'ch4_status'
];

export function sensorFields(row) {
  const result = {};

  for (const key of NUM)
    if (typeof row?.[key] === 'number' &&
        Number.isFinite(row[key]))
      result[key] = row[key];

  for (const key of STR)
    if (typeof row?.[key] === 'string' &&
        row[key].length <= 100)
      result[key] = row[key];

  if (row?.ch4_ppm === null)
    result.ch4_ppm = null;

  return result;
}

export function validTime(value, now = Date.now()) {
  return Number.isSafeInteger(value) &&
    value >= 1577836800000 &&
    value <= now + 60000;
}

export function normalizeRecord(nodeId, recordId, value, type) {
  const row = value && typeof value === 'object'
    ? value : {};

  const timestamp = row.timestamp;

  return {
    ...sensorFields(row),
    node: nodeId,
    record_id: recordId,
    node_id: Number(nodeId.slice(3)),
    record_type: type,
    timestamp: validTime(timestamp) ? timestamp : null
  };
}

export function parseMqtt(topic, payload, prefix, now = Date.now()) {
  if (!topic.startsWith(prefix + '/')) return null;

  const [node, type, ...extra] =
    topic.slice(prefix.length + 1).split('/');

  if (extra.length ||
      !NODE_IDS.includes(node) ||
      !['heartbeat', 'raw'].includes(type))
    return null;

  try {
    const row = JSON.parse(payload.toString());

    if (row.node_id !== Number(node.slice(3)) ||
        !validTime(row.timestamp, now))
      return null;

    if (type === 'raw' &&
        !['temperature', 'moisture', 'mq4_adc'].every(
          k => typeof row[k] === 'number' &&
          Number.isFinite(row[k])
        ))
      return null;

    return {
      node,
      type,
      timestamp: row.timestamp,
      data: {
        ...sensorFields(row),
        timestamp: row.timestamp
      }
    };
  } catch {
    return null;
  }
}
