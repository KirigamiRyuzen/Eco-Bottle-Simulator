import { requireUser, setCorsAndSecurity } from '../server/firebase-admin.js';
export default async function handler(req, res) {
  setCorsAndSecurity(res);
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method tidak diizinkan.' });
  const user = await requireUser(req, res);
  if (!user) return;
  return res.status(200).json({ user: { email: user.email, uid: user.uid } });
}
