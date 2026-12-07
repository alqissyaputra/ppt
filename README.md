# Galeri PPT — Platform Berbagi & Eksplorasi Presentasi

Platform web full-stack untuk mengunggah, mencari, mempratinjau slide, dan mengunduh berkas presentasi PowerPoint (`.ppt` / `.pptx`), dilengkapi kontrol menu dinamis dan kustomisasi tema warna secara real-time oleh Administrator.

## 1. Struktur Folder Proyek

```text
├── prisma/
│   └── schema.prisma              # Skema relasional Prisma ORM (SQLite / PostgreSQL)
├── scripts/
│   └── seed.ts                    # Skrip seed CLI (kategori, menu bawaan, tema, & sampel PPTX)
├── server/
│   ├── db.ts                      # Koneksi SQLite (node:sqlite) & inisialisasi tabel relasional
│   ├── pptxParser.ts              # Ekstraktor slide OOXML, thumbnail otomatis, & adapter LibreOffice
│   ├── seed.ts                    # Logika seed idempoten + sinkronisasi admin dari env
│   ├── middleware/
│   │   └── auth.ts                # JWT, HttpOnly cookie, proteksi CSRF, RBAC, & blokir menu dinamis
│   └── routes/
│       ├── auth.ts                # Register, login, logout, reset password, profil, & aktivasi admin
│       ├── public.ts              # Bootstrap tema/menu dinamis, kategori, tag, & info situs
│       ├── presentations.ts       # Galeri, pencarian, filter, upload PPTX, favorit, & unduh
│       └── admin.ts               # Dashboard statistik, kelola PPT/kategori/user/menu/tema/umum
├── src/
│   ├── assets/images/             # Aset gambar terkurasi
│   ├── components/                # Navbar 3-zona, Footer, AuthModal, PresentationCard, EditModal, Toast
│   ├── context/AppContext.tsx     # State global sesi (memori), tema dinamis, menu, & router SPA
│   ├── lib/                       # api.ts, theme.ts (preset & WCAG contrast checker), icons.tsx
│   ├── pages/
│   │   ├── admin/                 # Sub-halaman Dashboard Admin (Overview, PPT, Kategori, User, Menu, Tema, Umum)
│   │   ├── AdminPage.tsx          # Shell Admin dengan sidebar yang dapat dilipat
│   │   ├── HomePage.tsx           # Hero split-screen, strip metrik, & presentasi pilihan
│   │   ├── GalleryPage.tsx        # Pencarian, filter kategori/tag, pengurutan, & paginasi
│   │   ├── DetailPage.tsx         # Carousel slide viewer, layar penuh, unduh, favorit, & bagikan
│   │   ├── UploadPage.tsx         # Drag & drop upload dengan progress bar nyata
│   │   └── UserSpacePages.tsx     # PPT Saya, Favorit, Kategori, Profil, & Tentang
│   ├── types/index.ts             # Definisi tipe TypeScript bersama
│   ├── App.tsx                    # Router SPA & penjaga akses menu dinamis
│   └── index.css                  # Tailwind CSS v4 + CSS variables tema dinamis
├── server.ts                      # Entri server Express + Vite middleware / static dist
├── .env.example                   # Contoh variabel lingkungan
└── package.json
```

## 2. Alasan Pemilihan Tech Stack

- **React 19 + Vite + Tailwind CSS v4**: Memberikan waktu muat antarmuka SPA yang sangat cepat, pembaruan tema CSS variables (`--color-primary`, dll.) secara instan tanpa rebuild, serta ukuran bundle produksi yang ringkas.
- **Node.js + Express (`server.ts`)**: Menyatukan REST API, validasi upload file biner (`multer` + pengecekan magic bytes), rate limiting, dan penyajian frontend dalam satu proses port `3000`.
- **SQLite (`node:sqlite` + skema referensi `prisma/schema.prisma`)**: Berjalan langsung tanpa ketergantungan server basis data terpisah saat pengembangan, namun skema relasionalnya identik dan siap dimigrasikan ke PostgreSQL lewat `prisma/schema.prisma`.
- **Ekstraksi PPTX Bawaan + Adapter LibreOffice Headless**: File `.pptx` dibaca langsung dari arsip OOXML (`adm-zip`) sehingga pratinjau slide dan thumbnail Slide 1 tetap berjalan meski LibreOffice belum terpasang, dan otomatis mengonversi ke PDF apabila binary `soffice` tersedia di server produksi.

## 3. Panduan Instalasi & Menjalankan

1. **Salin konfigurasi lingkungan:**
   ```bash
   cp .env.example .env
   ```
   Isi `JWT_SECRET` (minimal 16 karakter acak) serta opsional `ADMIN_EMAIL` dan `ADMIN_PASSWORD`. Jika `ADMIN_PASSWORD` dikosongkan, kunjungi `/admin` untuk mengaktifkan akun administrator pertama langsung melalui form aktivasi aman.

2. **Instal dependensi & jalankan seed:**
   ```bash
   npm install
   npm run seed
   ```

3. **(Opsional untuk konversi PDF penuh) Instal LibreOffice di Ubuntu/Debian:**
   ```bash
   sudo apt-get update && sudo apt-get install -y libreoffice-impress
   ```

4. **Jalankan mode pengembangan / produksi:**
   ```bash
   npm run dev      # Pengembangan (Express + Vite HMR-free middleware di port 3000)
   npm run build    # Build produksi ke folder dist/
   npm start        # Jalankan server produksi
   ```

## 4. Saran Pengembangan Lanjutan

1. **Komentar & Diskusi per Slide**: Tambahkan tabel `comments` (`presentation_id`, `user_id`, `slide_number`, `body`) agar audiens dapat berdiskusi pada slide tertentu.
2. **Rating & Ulasan Kurasi**: Tambahkan skala bintang 1–5 pada halaman detail untuk menghitung rata-rata kualitas materi di algoritma pengurutan "Terpopuler".
3. **Notifikasi Real-Time**: Gunakan Server-Sent Events (SSE) atau WebSocket untuk memberi tahu pengguna saat presentasi mereka disetujui admin atau mendapat favorit baru.
4. **Penyimpanan Cloud S3 / Cloudflare R2**: Ganti `multer.diskStorage` di `server/routes/presentations.ts` dengan `@aws-sdk/client-s3` menggunakan variabel `S3_*` di `.env.example` dan signed download URL.
