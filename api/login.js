import { getAdmin, SESSION_COOKIE, SESSION_MAX_AGE, setCorsAndSecurity } from '../server/firebase-admin.js';

export default async function handler(req, res) {
  setCorsAndSecurity(res);
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method tidak diizinkan.' });
  const origin = req.headers.origin;
  const host = req.headers.host;
  if (origin && host && new URL(origin).host !== host) return res.status(403).json({ error: 'Origin tidak diizinkan.' });
  const { email, password } = req.body || {};
  if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
    return res.status(400).json({ error: 'Email dan password wajib diisi.' });
  }
  const apiKey = process.env.FIREBASE_WEB_API_KEY;
  if (!apiKey) return res.status(500).json({ error: 'FIREBASE_WEB_API_KEY belum diatur di Vercel.' });
  try {
    const authResponse = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(apiKey)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email.trim(), password, returnSecureToken: true }),
    });
    const authData = await authResponse.json();
    if (!authResponse.ok || !authData.idToken) {
      return res.status(401).json({ error: 'Email atau password salah, atau akun Firebase belum aktif.' });
    }
    const allowed = (process.env.DASHBOARD_ALLOWED_EMAILS || '')
      .split(',').map((item) => item.trim().toLowerCase()).filter(Boolean);
    if (!allowed.length) return res.status(500).json({ error: 'DASHBOARD_ALLOWED_EMAILS belum diatur di Vercel.' });
    if (!allowed.includes(String(authData.email || '').toLowerCase())) {
      return res.status(403).json({ error: 'Akun ini tidak diizinkan mengakses dashboard.' });
    }
    const sessionCookie = await getAdmin().auth().createSessionCookie(authData.idToken, { expiresIn: SESSION_MAX_AGE });
    res.setHeader('Set-Cookie', `${SESSION_COOKIE}=${sessionCookie}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_MAX_AGE / 1000}`);
    return res.status(200).json({ user: { email: authData.email, uid: authData.localId } });
  } catch (error) {
    console.error('Login error:', error.message);
    return res.status(500).json({ error: 'Login gagal karena konfigurasi server. Periksa Environment Variables Vercel.' });
  }
}
