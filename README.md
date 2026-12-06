# Eco-Bottle Simulator — Firebase Direct + EMQX + Vercel
Dashboard publik tanpa login. Lima node, Live (refresh 10 detik)/6/12/24 jam/semua waktu, raw/agregat, grafik, CSV.

## Arsitektur
- ESP32 -> Firebase RTDB langsung melalui HTTPS REST PATCH, tanpa Firebase Authentication atau Vercel ingest. Raw setiap 86,4 detik, agregat setiap 100 sampel. Firmware menyimpan `nodes/ESPx/latest`, `nodes/ESPx/last_seen`, `raw/ESPx/<eventId>`, `aggregated/ESPx/<eventId>`. Timestamp epoch milidetik.
- ESP32 -> EMQX TLS, retained `eco-bottle/ESPx/raw` dan `eco-bottle/ESPx/heartbeat` (10 detik). Server Vercel mengambil retained snapshot dalam koneksi singkat setiap refresh Live. Bukan MQTT permanen di browser; kredensial broker tidak dikirim ke browser. Jika EMQX gagal, riwayat Firebase tetap tersedia dan status online tidak diketahui.
- Dashboard -> GET `/api/dashboard` -> Firebase Admin + EMQX. Tidak ada endpoint ingest atau login, Railway tidak digunakan. Riwayat tidak auto-refresh di luar mode Live.
- Data CH4 mengikuti firmware: `ch4_ppm`, `ch4_status`, `mq4_adc_mv` (raw), `ch4_valid_count` (agregat). Di bawah 300 ppm atau di atas 10000 ppm tidak ditampilkan sebagai nilai numerik; ppm yang hilang tidak diganti 0. Grafik ADC terpisah; CSV tetap memuat ADC dan indeks lama. Nilai merupakan estimasi, baseline asumsi bukan kalibrasi gas standar.

## 1. Firebase
Gunakan RTDB yang sama dengan `FIREBASE_DATABASE_URL` di secrets.h. Rules yang sudah dipakai firmware boleh dipertahankan. `database.rules.json` merupakan contoh untuk proyek pengujian tanpa autentikasi (indeks timestamp dan izin tulis terbatas pada path ESP1–ESP5). Jangan menimpa rules proyek lain. Salin ke RTDB > Rules dan Publish hanya jika diperlukan. PERINGATAN: tanpa autentikasi, siapa pun yang mengetahui URL bisa mengirim/menimpa data di path yang diizinkan. Bukan keamanan produksi. Firebase Admin membaca meski public read false. Untuk web: Project Settings > Service Accounts > Generate new private key. Simpan JSON di luar repo. Tidak perlu Firebase Auth atau Web API Key.

## 2. EMQX
Gunakan broker dan prefix yang sama dengan firmware. Buat akun subscriber read-only untuk Vercel, dengan ACL subscribe `eco-bottle/+/raw` dan `eco-bottle/+/heartbeat`, tanpa izin publish. MQTT TLS 8883 (sesuaikan dengan Overview). Pastikan firmware menggunakan retained message, CA yang sesuai, dan NODE_ID berbeda.

## 3. GitHub dan Vercel
Ekstrak isi folder ke project lama, jangan hapus .git. Hapus api/ingest.js, api/login.js, api/logout.js, api/session.js bila masih tersisa dari versi lama. Periksa git status sebelum commit dan push. Jangan commit secrets.h, private key atau file .env. Import repo di https://vercel.com/new. Framework Vite, root ./, build npm run build, output dist, install npm install, Node 22. Environment Variables (Production dan Preview jika perlu):

| Key | Value |
|---|---|
| FIREBASE_DATABASE_URL | URL RTDB yang sama dengan firmware |
| FIREBASE_SERVICE_ACCOUNT | Seluruh isi JSON private key Firebase |
| EMQX_URL | mqtts://HOST:8883 |
| EMQX_USERNAME | Username subscriber |
| EMQX_PASSWORD | Password subscriber |
| EMQX_TOPIC | eco-bottle |

Hapus DEVICE_INGEST_TOKEN dan variabel login lama jika masih ada. Jangan gunakan awalan VITE_ untuk rahasia. Redeploy setelah mengubah env. Pastikan deployment publik jika dashboard harus dapat dibuka tanpa login. Tidak perlu memasukkan domain Vercel ke firmware.

## 4. Pengujian
`npm install`, `npm run build`; `npm run dev` hanya frontend, gunakan `npx vercel dev` untuk menjalankan API lokal. `node --test tests/*.test.js` menguji parser dan helper. Pastikan serial ESP32 menunjukkan Firebase HTTP 204/2xx dan MQTT CONNECTED. Periksa data Firebase, retained topic EMQX, buka dashboard Vercel, cek filter dan CSV. Firmware harus mengirim data aktual; tidak ada demo otomatis. Uji cloud dan perangkat perlu dilakukan pada deployment sebenarnya. Firebase gagal dapat menahan sampling karena retry firmware; buffer RAM tidak bertahan jika listrik mati. Semua waktu dapat menjadi berat jika riwayat sangat besar. Dashboard baca publik dan database tulis tanpa auth adalah risiko yang harus diterima hanya untuk pengujian.
