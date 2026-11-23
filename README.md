# Beatchis

Aplikasi Web Progresif (PWA) pribadi bergaya iPhone (iOS) untuk melacak pengeluaran BBM (input manual), biaya kendaraan, pengingat servis, analitik grafik, dan pelacak trip GPS real-time.

## Fitur Utama
- **Ringkasan & Multi-Kendaraan**: Mendukung mobil & motor, statistik rata-rata konsumsi (`km/L` / `L/100km`), biaya per km, odometer terkini.
- **Log BBM ala Fuelio**: Pengisian penuh (*Full Tank*), parsial, flag lupa catat (*Missed Previous*), kalkulator otomatis liter ↔ nominal, dan lokasi GPS SPBU opsional.
- **Trip GPS Real-Time**: Pelacakan lokasi live via Geolocation API + Screen Wake Lock API + peta interaktif Leaflet/OpenStreetMap, kompresi rute *Encoded Polyline*, dan estimasi biaya BBM per trip.
- **Biaya Lain & Pengingat Servis**: Catat servis, ganti oli, tol, parkir, cuci, pajak + pengingat berbasis km atau tanggal.
- **Offline-First + Cloudflare D1 Sync**: Tetap bekerja offline dengan IndexedDB + *outbox sync queue*, dan otomatis tersinkronisasi ke **Cloudflare Workers + D1 (SQLite)** saat online.
- **Akses Pribadi (Single-User Lock)**: Terkunci dengan password pribadi (*HttpOnly signed session cookie*) atau **Cloudflare Zero Trust Access**, sehingga hanya pemilik yang dapat mengakses PWA & database.
- **Ekspor & Backup**: Ekspor CSV dan Backup/Restore JSON.

## Menjalankan Secara Lokal
1. Salin `.dev.vars.example` menjadi `.dev.vars` lalu isi `ADMIN_PASSWORD` dan `AUTH_SECRET`.
2. Terapkan migrasi database D1 lokal:
   ```bash
   npm run db:migrate:local
   ```
3. Jalankan backend Worker + D1 lokal di terminal 1, dan Vite dev server di terminal 2:
   ```bash
   npm run dev:worker
   npm run dev
   ```
   *(Atau jalankan `npm run build && npm run dev:worker` untuk menguji hasil build PWA penuh langsung dari Worker).*

## Deployment Gratis ke Cloudflare (Rp 0)
1. Login ke Cloudflare via Wrangler:
   ```bash
   npx wrangler login
   ```
2. Buat database D1 remote:
   ```bash
   npx wrangler d1 create beatchis-db
   ```
   Salin `database_id` yang muncul ke dalam `wrangler.jsonc`.
3. Terapkan migrasi tabel SQL ke D1 remote:
   ```bash
   npm run db:migrate:remote
   ```
4. Atur secret password & signing key di Cloudflare (tidak pernah masuk ke kode):
   ```bash
   npx wrangler secret put ADMIN_PASSWORD
   npx wrangler secret put AUTH_SECRET
   ```
5. Build dan deploy aplikasi + API sekaligus:
   ```bash
   npm run deploy
   ```
6. Buka URL `*.workers.dev` yang dihasilkan di **Safari iPhone** / **Chrome Android**, masukkan password pribadi Anda, lalu pilih **Share → Add to Home Screen** untuk memasang sebagai PWA.

## Build Aplikasi iOS Native (Capacitor + Background GPS dari Windows)
Project ini sudah dilengkapi konfigurasi **Capacitor** (`capacitor.config.ts`) dan `@capacitor-community/background-geolocation` agar GPS & profil kecepatan tetap berjalan di iPhone saat layar dimatikan di saku.
1. Setelah backend Cloudflare Workers ter-deploy, masukkan URL `*.workers.dev` Anda ke `VITE_API_BASE_URL` di `codemagic.yaml` (atau input workflow GitHub Actions `.github/workflows/ios-build.yml`).
2. Push repository ke GitHub, lalu jalankan build macOS cloud via **Codemagic** atau **GitHub Actions → Build iOS IPA** untuk mendapatkan `Beatchis-unsigned.ipa`.
3. Pasang `.ipa` ke iPhone Anda via **Sideloadly**, **AltStore**, atau **SideStore** (atau TestFlight jika memiliki Apple Developer).
