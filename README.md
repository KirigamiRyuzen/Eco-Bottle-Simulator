# Eco-Bottle Simulator — EMQX + Firebase + Vercel
Dashboard publik tanpa login. Lima ESP32, data mentah/agregat, Live/6/12/24 jam/Semua, CSV. Tidak ada Firebase Authentication untuk pengunjung.

## Alur
- ESP32 mengirim heartbeat retained setiap 10 detik dan data raw retained setiap sampel (86,4 detik) melalui MQTT TLS EMQX. Dashboard melakukan polling 10 detik dalam mode Live. Fungsi Vercel membuka koneksi MQTT singkat, membaca retained snapshot, lalu menutup koneksi; bukan koneksi WebSocket permanen pada browser.
- ESP32 juga POST data raw/agregat ke `/api/ingest` dengan token perangkat. Firebase Admin menyimpan log idempoten menurut event_id, termasuk timestamp. Railway tidak digunakan.
- Jika EMQX tidak tersedia, dashboard tetap membaca riwayat Firebase dan menampilkan peringatan; status saat itu berdasarkan log terakhir, bukan heartbeat. Jika Firebase gagal, dashboard menampilkan error.

## 1. Firebase
Buat Realtime Database; salin URL. Project settings > Service accounts > Generate new private key (atau pakai key yang sudah sesuai). Simpan JSON di luar repository. Admin SDK membaca/menulis dari server. Jangan buka database publik. `database.rules.json` adalah contoh; jangan timpa database yang digunakan proyek lain. Tambahkan indeks `timestamp` untuk `raw/$nodeId` dan `aggregated/$nodeId` jika belum ada. Tidak perlu Web API Key atau user Firebase Auth.

## 2. EMQX
Gunakan deployment EMQX Cloud; pada Overview salin hostname, port MQTT TLS (Serverless: 8883), dan CA certificate. Buat akun MQTT publisher untuk ESP32 dan akun subscriber read-only untuk Vercel; gunakan authorization/ACL agar publisher hanya publish topic perangkatnya, subscriber hanya subscribe `eco-bottle/+/heartbeat` dan `eco-bottle/+/raw`. Tolak hak akses lain. Jangan gunakan akun admin broker. Firmware memakai topic retained berikut:
- `eco-bottle/ESP1/heartbeat` hingga ESP5
- `eco-bottle/ESP1/raw` hingga ESP5
Contoh heartbeat: `{"node_id":1,"timestamp":1795642800000}`. Timestamp epoch milidetik dari NTP. Raw memakai field sensor firmware ditambah timestamp. Tidak diperlukan webhook/rule engine. Jika broker menyediakan WSS untuk Vercel, gunakan URL WSS lengkap sesuai broker; MQTT TLS `mqtts://HOST:8883` direkomendasikan. Dokumentasi: https://docs.emqx.com/en/cloud/latest/connect_to_deployments/esp32.html

## 3. Vercel
Upload isi folder web ke GitHub (jangan hapus .git). Import repo ke Vercel; framework Vite, root `./`, build `npm run build`, output `dist`, install `npm install`, Node 22. Tambahkan env berikut di Project Settings > Environment Variables (Production dan Preview jika dipakai):

| Key | Value |
|---|---|
| FIREBASE_DATABASE_URL | URL RTDB |
| FIREBASE_SERVICE_ACCOUNT | Seluruh JSON private key Firebase |
| EMQX_URL | mqtts://HOST:8883 |
| EMQX_USERNAME | Akun subscriber read-only |
| EMQX_PASSWORD | Password subscriber |
| EMQX_TOPIC | eco-bottle |
| DEVICE_INGEST_TOKEN | Token acak panjang minimal 32 karakter; samakan pada firmware |

Jangan pakai awalan VITE_ untuk rahasia. Hapus env login lama bila ada. Deploy ulang setelah menyimpan env. URL deployment produksi harus dapat diakses tanpa Deployment Protection untuk pengunjung dan perangkat. Buat token lokal dengan `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. Jangan commit token atau service account.

## 4. Firmware
Gunakan ZIP firmware terpisah. Isi secrets.h lokal, CA sesuai broker, dan NODE_ID 1 sampai 5. Pastikan Wi-Fi dapat mengakses NTP, MQTT 8883 dan HTTPS 443. Upload ESP32 setelah Vercel selesai deploy.

## 5. Database
`nodes/ESP1/last_seen`, `nodes/ESP1/latest`, `raw/ESP1/<event_id>`, `aggregated/ESP1/<event_id>`, begitu pula ESP2–ESP5. Riwayat raw berisi sample_index, temperature, moisture, soil_adc, mq4_adc, temp_status, mq4_status, timestamp, node_id. Agregat berisi sample_index, temperature, moisture, soil_adc, mq4_adc, ch4_index, temp_status, compost_status, sample_count, daily_sample, timestamp, node_id. Timestamp epoch ms. Retry dengan event ID sama tidak menggandakan log.

## 6. Pengujian
`npm install` lalu `npm run build`. `npm run dev` hanya frontend; fungsi server tersedia pada `npx vercel dev` atau deployment. Cek MQTTX untuk topic retained; cek Serial Monitor (MQTT CONNECTED, LOG raw HTTP 200), kemudian Firebase dan dashboard. Pastikan export CSV sesuai filter. `node --test tests/*.test.js` menguji parser tanpa koneksi cloud. Uji integrasi nyata memerlukan akun, broker, deployment, dan firmware fisik. Mode Live melakukan pembacaan berkala; jumlah request/kuota Vercel dan Firebase bertambah dengan jumlah pengunjung. Dashboard dan log baca publik; endpoint tulis memerlukan token. Tidak ada jaminan log saat mati listrik sebelum berhasil dikirim karena buffer masih RAM. Retry HTTP menahan sampling sampai log pending tersimpan.
