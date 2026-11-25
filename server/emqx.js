import mqtt from 'mqtt';
import { parseMqtt } from './sensor-data.js';
// Function Vercel bersifat singkat, bukan subscriber yang selalu hidup.
// Baca retained snapshot, lalu tutup koneksi. Tidak mengirim kredensial ke browser.
export async function readMqttSnapshot(nodeIds) {
  const url = process.env.EMQX_URL;
  const username = process.env.EMQX_USERNAME;
  const password = process.env.EMQX_PASSWORD;
  const prefix = (process.env.EMQX_TOPIC || 'eco-bottle').replace(/\/+$/, '');
  if (!url || !username || !password || !prefix || /[+#]/.test(prefix)) return { status:'not_configured', nodes:{} };
  if (!/^(mqtts|wss):\/\//.test(url)) return {status:'error',nodes:{}};
  return new Promise(resolve => {
    let client, settled = false, subscribed = false, collectTimer;
    const nodes = {};
    const finish = status => {
      if (settled) return;
      settled = true;
      clearTimeout(deadline); clearTimeout(collectTimer);
      if (client) client.end(true);
      resolve({status,nodes});
    };
    const deadline = setTimeout(() => finish(subscribed ? 'connected' : 'error'), 5500);
    try {
      client = mqtt.connect(url, {username,password,clean:true,reconnectPeriod:0,connectTimeout:3500,rejectUnauthorized:true});
      client.on('error', () => finish('error'));
      client.on('close', () => { if (!settled) finish('error'); });
      client.on('message', (topic,payload) => {
        const msg = parseMqtt(topic,payload,prefix);
        if (!msg || !nodeIds.includes(msg.node)) return;
        const entry = nodes[msg.node] ||= {};
        if (msg.type === 'heartbeat') entry.last_seen = Math.max(entry.last_seen || 0, msg.timestamp);
        if (msg.type === 'raw' && (!entry.latest || entry.latest.timestamp <= msg.timestamp)) entry.latest = msg.data;
      });
      client.on('connect', () => {
        const topics = nodeIds.flatMap(n => [`${prefix}/${n}/heartbeat`,`${prefix}/${n}/raw`]);
        client.subscribe(topics,{qos:0},(err,grants) => {
          if (err || !grants || grants.length !== topics.length || grants.some(g => g.qos > 2)) return finish('error');
          subscribed = true;
          collectTimer = setTimeout(() => finish('connected'),1200);
        });
      });
    } catch { finish('error'); }
  });
}
