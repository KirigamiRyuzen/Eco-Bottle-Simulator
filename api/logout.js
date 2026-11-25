import { SESSION_COOKIE, setCorsAndSecurity } from '../server/firebase-admin.js';
export default async function handler(req, res) {
  setCorsAndSecurity(res);
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method tidak diizinkan.' });
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`);
  return res.status(200).json({ ok: true });
}
