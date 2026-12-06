# TOEFL iBT Practice PWA (Format 2026)

Aplikasi web dan **Progressive Web App (PWA)** untuk latihan mandiri **TOEFL iBT format 2026**. Dirancang agar bisa langsung dipakai oleh pengguna awam melalui satu tautan, dapat di-install dari browser menjadi aplikasi desktop/mobile, dan menyimpan seluruh progres secara lokal tanpa perlu membuat akun.

🔗 **Live App:** https://fatlhr.github.io/toefl-prep-pwa/

---

## Fitur Utama

- **Simulasi Real TOEFL iBT (Berurutan & Adaptif)**
  - Mengikuti alur resmi **Reading → Listening → Speaking → Writing** dalam satu sesi penuh.
  - **Two-Stage Adaptive** pada Reading dan Listening (*Router Module* → *Lower / Upper Module*).
  - Mengacak paket soal berbeda di setiap sesi baru agar tidak mengulang soal yang sama berturut-turut.
- **Bank Soal Lengkap (73 Paket Soal)**
  - **8** Reading, **14** Listening (audio `.mp3`), **15** Speaking (audio & ilustrasi `.webp`), dan **36** Writing.
  - Mode belajar bebas dengan filter kategori, pencarian topik, kunci jawaban, transkrip audio, dan tombol **Jelaskan Jawaban (AI)**.
- **Antarmuka Ujian Minimalis (Desktop & Mobile)**
  - **Desktop:** Tampilan *50/50 split-pane* (materi/bacaan bernomor baris di kiri, 1 pertanyaan + *strikethrough* opsi + tombol `Proceed` di kanan), dilengkapi *Zoom*, *Flag*, dan *Navigator Grid*.
  - **Mobile:** Header 1 baris ringkas, *Bottom Navigation*, switcher 1-tap `Bacaan | Pertanyaan` tanpa *nested scroll*, dan *Sticky Bottom Exam Dock*.
- **Mode Guest vs Mode Akses PIN**
  - **Mode Guest (100% Gratis, Tanpa AI):** Reading, Listening, Adaptive Simulation, *Build a Sentence*, perekaman audio Speaking, serta penilaian **Word-Match lokal** (*Listen & Repeat* via Web Speech API).
  - **Mode Akses PIN (AI DeepSeek Aktif):** Penilaian & *Model Rewrite* AI untuk Speaking (transkrip Web Speech API) dan Writing (*Write an Email* & *Academic Discussion*), serta penjelasan soal dalam Bahasa Indonesia di Bank Soal.
- **Auto-Save, Progress Report & Backup Lokal**
  - Progres ujian otomatis tersimpan di `localStorage` (bisa dilanjutkan jika tab tidak sengaja tertutup).
  - Riwayat skor dan rekaman audio tersimpan lokal di **IndexedDB**.
  - Halaman **Progress** dilengkapi tooltip penjelasan, **Cetak / Simpan PDF**, **Export CSV**, serta **Backup & Restore (`.json`)**.

---

## Cara Menggunakan

1. Buka **https://fatlhr.github.io/toefl-prep-pwa/** di Chrome, Edge, atau Safari.
2. *(Opsional)* Klik tombol **Install** pada banner atau ikon *Install App* di address bar browser untuk memasangnya sebagai aplikasi desktop/HP.
3. Langsung mulai latihan dengan **Mode Guest**, atau klik status **Guest** di pojok kanan atas untuk memasukkan **Access PIN** (atau buka tautan `?pin=...` yang dibagikan) agar fitur AI DeepSeek aktif.

---

## Tech Stack & Arsitektur

- **Frontend & PWA:** React 19, TypeScript, Vite, `vite-plugin-pwa` (Workbox offline caching), Lucide Icons.
- **Penyimpanan Lokal:** IndexedDB (`idb`) & `localStorage`.
- **Transkripsi Suara:** Web Speech API (gratis bawaan browser Chrome/Edge) + `MediaRecorder`.
- **AI Proxy:** Cloudflare Workers ([`worker/`](worker/README.md)) yang meneruskan permintaan ke **DeepSeek API** dengan proteksi `X-Access-Pin` dan pembatasan CORS.
- **Hosting:** GitHub Pages (otomatis via [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml)).

---

## Pengembangan Lokal

### 1. Jalankan Frontend

```bash
npm ci
npm run dev
```

Untuk build produksi dan preview lokal:

```bash
npm run build
npm run preview
```

### 2. Deploy Cloudflare Worker Proxy

Detail lengkap ada di [`worker/README.md`](worker/README.md):

```bash
cd worker
npx wrangler login
npx wrangler secret put DEEPSEEK_API_KEY
npx wrangler secret put ACCESS_PIN
npx wrangler deploy
```

---

## Catatan & Disclaimer

- Seluruh skor Band (skala `1.0–6.0`) yang ditampilkan adalah **estimasi latihan mandiri tidak resmi**, bukan skor resmi TOEFL iBT.
- TOEFL dan TOEFL iBT adalah merek dagang terdaftar milik ETS. Proyek ini bersifat independen dan tidak berafiliasi dengan ETS.
- Struktur dan bank soal awal diadaptasi dari proyek open-source [`jayin92/toefl-prep-tool`](https://github.com/jayin92/toefl-prep-tool).
