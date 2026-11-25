import { timingSafeEqual } from 'node:crypto';
import { getAdmin, setCorsAndSecurity } from '../server/firebase-admin.js';
import { parseIngest } from '../server/sensor-data.js';
function authorized(req) {
  const secret = process.env.DEVICE_INGEST_TOKEN;
  const received = req.headers.authorization;
  if (!secret || !received || typeof received !== 'string') return false;
  const a = Buffer.from(`Bearer ${secret}`), b = Buffer.from(received);
  return a.length === b.length && timingSafeEqual(a,b);
}
export default async function handler(req,res) {
  setCorsAndSecurity(res);
  if (req.method !== 'POST') return res.status(405).json({error:'Method tidak diizinkan.'});
  if (!authorized(req)) return res.status(401).json({error:'Unauthorized.'});
  let body = req.body;
  try { if (typeof body === 'string') body = JSON.parse(body); } catch { return res.status(400).json({error:'JSON tidak valid.'}); }
  const input = parseIngest(body);
  if (!input) return res.status(400).json({error:'Data sensor tidak valid.'});
  try {
    const {node,type,event_id,row} = input;
    const db = getAdmin().database();
    // ID stabil: retry firmware tidak menggandakan log.
    const result = await db.ref(`${type}/${node}/${event_id}`).transaction(old => old ?? row);
    const stored = result.snapshot.val();
    await db.ref(`nodes/${node}`).transaction(old => {
      const current = old && typeof old === 'object' ? old : {};
      current.last_seen = Math.max(Number(current.last_seen)||0, stored.timestamp);
      if (type === 'raw' && (!current.latest || Number(current.latest.timestamp) <= stored.timestamp)) current.latest = stored;
      return current;
    });
    return res.status(200).json({ok:true});
  } catch (error) {
    console.error('Ingest failed:', error.message);
    return res.status(500).json({error:'Gagal menyimpan log.'});
  }
}
