import admin from 'firebase-admin';

let app;
export function getAdmin() {
  if (app) return app;
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  const databaseURL = process.env.FIREBASE_DATABASE_URL;
  if (!raw || !databaseURL) throw new Error('Konfigurasi Firebase server belum lengkap di Vercel.');
  let serviceAccount;
  try { serviceAccount = JSON.parse(raw); }
  catch { throw new Error('FIREBASE_SERVICE_ACCOUNT harus berisi JSON service account yang valid.'); }
  app = admin.apps.length ? admin.app() : admin.initializeApp({
    credential: admin.credential.cert(serviceAccount),
    databaseURL,
  });
  return app;
}

export const SESSION_COOKIE = '__Host-eco_bottle_session';
export const SESSION_MAX_AGE = 5 * 24 * 60 * 60 * 1000;

export function setCorsAndSecurity(res) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
}

export async function requireUser(req, res) {
  const cookie = req.cookies?.[SESSION_COOKIE];
  if (!cookie) {
    res.status(401).json({ error: 'Sesi login tidak ditemukan. Silakan masuk kembali.' });
    return null;
  }
  try {
    const decoded = await getAdmin().auth().verifySessionCookie(cookie, true);
    const allowed = (process.env.DASHBOARD_ALLOWED_EMAILS || '')
      .split(',').map((email) => email.trim().toLowerCase()).filter(Boolean);
    if (!allowed.length || !allowed.includes(String(decoded.email || '').toLowerCase())) {
      res.status(403).json({ error: 'Akun ini tidak diizinkan mengakses dashboard.' });
      return null;
    }
    return decoded;
  } catch {
    res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`);
    res.status(401).json({ error: 'Sesi login tidak valid atau kedaluwarsa.' });
    return null;
  }
}
