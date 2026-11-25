// Semua akses Firebase dilakukan melalui Vercel Functions.
// Tidak ada Firebase API key, service account, atau password di bundle browser.
export const firebaseConfigured = true;
export const authRequired = true;

async function api(path, options = {}) {
  const response = await fetch(path, {
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || `Permintaan gagal (${response.status}).`);
  return payload;
}

export function watchAuth(callback) {
  let active = true;
  api('/api/session')
    .then((result) => { if (active) callback(result.user || null); })
    .catch(() => { if (active) callback(null); });
  return () => { active = false; };
}

export async function loginWithEmail(email, password) {
  const result = await api('/api/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
  window.location.reload();
  return result;
}

export async function logout() {
  await api('/api/logout', { method: 'POST', body: '{}' });
  window.location.reload();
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
