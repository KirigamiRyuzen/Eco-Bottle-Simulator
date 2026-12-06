export function gasValue(record) {
  return typeof record?.ch4_ppm === 'number' && Number.isFinite(record.ch4_ppm)
    && record.ch4_ppm >= 300 && record.ch4_ppm <= 10000
    && ['ESTIMATE', 'PARTIAL_RANGE'].includes(record.ch4_status) ? record.ch4_ppm : null;
}
export function gasDisplay(record) {
  const value = gasValue(record);
  if (value !== null) return value.toLocaleString('id-ID', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  if (record?.ch4_status === 'BELOW_RANGE') return '<300';
  if (record?.ch4_status === 'ABOVE_RANGE') return '>10000';
  return '—';
}

export function csvCell(value) {
  let text = value === undefined || value === null ? '' : String(value);
  // Public-write RTDB: cegah formula injection pada teks CSV.
  if (typeof value === 'string' && /^[\s]*[=+@-]|^[\t\r\n]/.test(text)) text = "'" + text;
  return `"${text.replace(/"/g, '""')}"`;
}
