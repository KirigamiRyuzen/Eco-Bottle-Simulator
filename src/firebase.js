// Semua akses Firebase dilakukan melalui Vercel Functions.
// Service account hanya berada di server; dashboard tidak memerlukan login.
export const firebaseConfigured = true;

async function api(path, options = {}) {
  const response = await fetch(path, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || `Permintaan gagal (${response.status}).`);
  return payload;
}

export async function loadFirebaseDashboard({ nodeIds, type, rangeHours }) {
  const params = new URLSearchParams({
    nodes: nodeIds.join(','),
    type,
    rangeHours: rangeHours === null ? 'all' : String(rangeHours),
  });
  const result = await api(`/api/dashboard?${params.toString()}`);
  return result;
}
