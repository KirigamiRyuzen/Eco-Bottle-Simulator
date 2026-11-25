# Eco-Bottle Simulator — Vercel + Firebase (server-side secrets)

Dashboard lima node ESP32 (ESP1–ESP5), dengan login email/password, status node, grafik, filter Live/6/12/24 jam/Semua waktu, data Raw/Aggregated, dan ekspor CSV.

## Keamanan yang dipakai

- Browser **tidak** menginisialisasi Firebase dan tidak menerima service-account key, Firebase Web API key, atau password database.
- Browser login ke `/api/login`. Server memvalidasi akun ke Firebase Authentication lalu membuat session cookie `HttpOnly; Secure; SameSite=Lax`.
- Endpoint `/api/dashboard` memeriksa session cookie dan allowlist email sebelum membaca Realtime Database menggunakan Firebase Admin SDK.
- Kredensial hanya disimpan di Vercel Environment Variables, bukan di source code/GitHub.
- `DASHBOARD_ALLOWED_EMAILS` wajib diisi. Email lain di Firebase Authentication tidak dapat membuka dashboard.

> Catatan: Firebase Web API key bukan password atau kunci Admin; Firebase memang menganggapnya identifier project yang boleh terlihat pada aplikasi web. Pada versi ini API key tetap diletakkan di server agar tidak perlu ada konfigurasi Firebase di bundle browser. **Service account private key** adalah rahasia yang wajib dijaga.

## 1. Siapkan Firebase

1. Buat/pilih project Firebase.
2. Buka **Authentication → Sign-in method → Email/Password**, aktifkan.
3. Buka **Authentication → Users → Add user**, buat email dan password untuk login dashboard. Password dimasukkan pengguna pada halaman login, bukan ditulis di kode atau GitHub.
4. Buka **Realtime Database**, buat database dan salin URL-nya, misalnya `https://PROJECT-ID-default-rtdb.asia-southeast1.firebasedatabase.app`.
5. Buka **Project settings → Service accounts → Firebase Admin SDK → Generate new private key**. Unduh JSON service account. Simpan file ini secara privat; jangan commit atau mengirimkannya ke GitHub.
6. Buka **Project settings → General → Your apps** (Web App) dan salin Firebase Web API Key (`apiKey`).
7. Deploy `database.rules.json` ke Realtime Database Rules. Rules yang disertakan membatasi pembacaan langsung dari browser; API server memakai Admin SDK dan harus dilindungi oleh session + allowlist.

## 2. Deploy ke Vercel

1. Push folder project ke repository GitHub. Pastikan file service account JSON, `.env`, dan file rahasia lain **tidak** ada di repository.
2. Di Vercel pilih **Add New → Project**, import repository tersebut. Framework akan terdeteksi sebagai Vite; Build Command `npm run build`, Output Directory `dist`.
3. Sebelum atau sesudah deploy, buka **Project → Settings → Environment Variables**. Tambahkan variabel berikut untuk Production (tambahkan Preview/Development hanya jika memang diperlukan):

| Name | Value |
|---|---|
| `FIREBASE_WEB_API_KEY` | Web API Key dari Firebase Project Settings |
| `FIREBASE_DATABASE_URL` | URL Realtime Database |
| `FIREBASE_SERVICE_ACCOUNT` | **Seluruh isi JSON** service account, satu baris juga boleh |
| `DASHBOARD_ALLOWED_EMAILS` | Email yang boleh login, contoh `operator@contoh.com` (bisa beberapa email dipisahkan koma) |

4. Untuk `FIREBASE_SERVICE_ACCOUNT`, buka JSON yang diunduh, salin seluruh `{ ... }` termasuk `private_key`, lalu tempel sebagai value Environment Variable. Jangan menaruhnya di `.env.example`, source code, atau GitHub.
5. Klik **Save**, lalu lakukan **Redeploy** agar variabel diterapkan ke deployment.
6. Buka domain Vercel. Login menggunakan email/password yang dibuat di Firebase Authentication dan email tersebut harus tercantum di `DASHBOARD_ALLOWED_EMAILS`.

### Mengubah Environment Variables

Setiap perubahan Environment Variables perlu **Redeploy**. Jangan memakai awalan `VITE_` untuk rahasia: variabel `VITE_*` akan dimasukkan ke bundle frontend dan dapat dibaca pengunjung melalui browser.

## 3. Jalankan lokal (opsional)

Perlu Node.js 20+.

```bash
npm install
npm run dev
```

Untuk pengujian lokal dengan backend API, buat `.env.local` berisi empat variabel di atas. `.env.local` sudah diabaikan Git. Isi `FIREBASE_SERVICE_ACCOUNT` sebagai JSON satu baris. Jangan pernah commit `.env.local`.

## 4. Format data Firebase yang dibaca

```text
nodes/
  ESP1/
    last_seen: 1795400000000
    latest/
      node_id: 1
      sample_index: 12
      temperature: 30.25
      moisture: 54
      soil_adc: 1910
      mq4_adc: 840
      timestamp: 1795400000000

raw/ESP1/{recordId}/
  node_id: 1
  sample_index: 12
  temperature: 30.25
  moisture: 54
  soil_adc: 1910
  mq4_adc: 840
  temp_status: "NORMAL"
  mq4_status: "NORMAL"
  timestamp: 1795400000000

aggregated/ESP1/{recordId}/
  node_id: 1
  temperature: 30.20
  moisture: 53
  soil_adc: 1920
  mq4_adc: 835
  ch4_index: 47
  temp_status: "NORMAL"
  compost_status: "STABIL"
  sample_count: 100
  daily_sample: 1
  sample_index: 1
  timestamp: 1795400000000
```

Ulangi path ESP1 untuk ESP2–ESP5. Setiap record harus memiliki `timestamp` Unix epoch **milidetik**. `nodes/{ESPn}/last_seen` juga harus diperbarui dengan timestamp milidetik.

## 5. Penting: dashboard bukan writer perangkat

API Vercel pada project ini hanya menangani **login dan pembacaan dashboard**. Firmware ESP32 perlu memiliki jalur pengiriman data tersendiri yang menulis ke struktur di atas. Jangan memasukkan service account private key ke firmware. Untuk ingest data, gunakan backend tepercaya dengan token perangkat terbatas atau mekanisme autentikasi terpisah. Jangan membuka `.write: true` untuk seluruh database.

## 6. Struktur project

```text
eco-bottle-simulator-web/
├── api/
│   ├── login.js
│   ├── logout.js
│   ├── session.js
│   └── dashboard.js
├── server/
│   └── firebase-admin.js
├── src/
│   ├── firebase.js       # client wrapper ke API Vercel; tanpa secret
│   ├── main.js
│   └── styles.css
├── database.rules.json
├── .env.example
├── .gitignore
├── firebase.json
├── index.html
├── package.json
└── vercel.json
```

## 7. Checklist sebelum GitHub

- [ ] Tidak ada file service account JSON di folder project/repository.
- [ ] Tidak ada `.env`, `.env.local`, token, password, atau private key yang di-commit.
- [ ] `.gitignore` tetap aktif.
- [ ] `DASHBOARD_ALLOWED_EMAILS` diisi hanya email yang berwenang.
- [ ] Realtime Database Rules tidak mengizinkan read/write publik.
- [ ] Service account hanya disimpan di Vercel Environment Variables.
