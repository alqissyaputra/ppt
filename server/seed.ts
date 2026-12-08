import fs from 'fs';
import path from 'path';
import bcrypt from 'bcryptjs';
import { db, PATHS, slugify } from './db.ts';
import { createSeedPptxFile } from './pptxParser.ts';

export async function runSeed(): Promise<void> {
  // 1. Pengaturan Situs & Tema Bawaan
  db.prepare(`
    INSERT OR IGNORE INTO site_settings (
      id, site_name, site_description, max_upload_mb, allowed_formats,
      require_moderation, theme_preset, theme_mode,
      color_primary, color_secondary, color_accent, color_background, color_text
    ) VALUES (
      1,
      'Galeri PPT',
      'Platform kurasi dan berbagi slide presentasi profesional untuk pendidik, peneliti, desainer, dan tim bisnis.',
      25,
      '.ppt,.pptx',
      0,
      'Biru Profesional',
      'light',
      '#1d4ed8',
      '#334155',
      '#0284c7',
      '#f8fafc',
      '#0f172a'
    )
  `).run();

  // 2. Menu Pengguna Bawaan (Dinamis di database)
  const defaultMenus = [
    { key: 'beranda', label: 'Beranda', href: '/', icon: 'Home', sort_order: 1, visibility_role: 'both', is_system: 1 },
    { key: 'galeri', label: 'Galeri PPT', href: '/galeri', icon: 'LayoutGrid', sort_order: 2, visibility_role: 'both', is_system: 1 },
    { key: 'upload', label: 'Upload PPT', href: '/upload', icon: 'UploadCloud', sort_order: 3, visibility_role: 'user', is_system: 1 },
    { key: 'ppt-saya', label: 'PPT Saya', href: '/ppt-saya', icon: 'FolderKanban', sort_order: 4, visibility_role: 'user', is_system: 1 },
    { key: 'favorit', label: 'Favorit', href: '/favorit', icon: 'Heart', sort_order: 5, visibility_role: 'user', is_system: 1 },
    { key: 'kategori', label: 'Kategori', href: '/kategori', icon: 'Layers', sort_order: 6, visibility_role: 'both', is_system: 1 },
    { key: 'profil', label: 'Profil', href: '/profil', icon: 'User', sort_order: 7, visibility_role: 'user', is_system: 1 },
    { key: 'tentang', label: 'Tentang', href: '/tentang', icon: 'Info', sort_order: 8, visibility_role: 'both', is_system: 1 },
  ];

  const insertMenu = db.prepare(`
    INSERT OR IGNORE INTO menus (key, label, href, icon, sort_order, is_active, visibility_role, is_external, is_system)
    VALUES (?, ?, ?, ?, ?, 1, ?, 0, ?)
  `);
  for (const m of defaultMenus) {
    insertMenu.run(m.key, m.label, m.href, m.icon, m.sort_order, m.visibility_role, m.is_system);
  }

  // 3. Kategori Awal
  const defaultCategories = [
    { name: 'Pendidikan', description: 'Bahan ajar, kurikulum, metodologi penelitian, dan materi kuliah.', sort_order: 1 },
    { name: 'Bisnis', description: 'Pitch deck, strategi korporasi, laporan tahunan, dan rencana keuangan.', sort_order: 2 },
    { name: 'Teknologi', description: 'Arsitektur perangkat lunak, rekayasa AI, keamanan siber, dan infrastruktur cloud.', sort_order: 3 },
    { name: 'Kesehatan', description: 'Riset klinis, edukasi kesehatan masyarakat, dan manajemen rumah sakit.', sort_order: 4 },
    { name: 'Desain', description: 'Sistem desain, tipografi, portofolio produk, dan riset pengalaman pengguna.', sort_order: 5 },
    { name: 'Lainnya', description: 'Materi presentasi lintas disiplin dan topik umum lainnya.', sort_order: 6 },
  ];

  const insertCat = db.prepare(`
    INSERT OR IGNORE INTO categories (name, slug, description, sort_order)
    VALUES (?, ?, ?, ?)
  `);
  for (const c of defaultCategories) {
    insertCat.run(c.name, slugify(c.name), c.description, c.sort_order);
  }

  // 4. Sinkronkan Admin Pertama apabila ADMIN_EMAIL & ADMIN_PASSWORD diset di environment (.env)
  const envAdminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const envAdminPassword = process.env.ADMIN_PASSWORD?.trim();
  const envAdminName = process.env.ADMIN_NAME?.trim() || 'Administrator Galeri PPT';

  if (envAdminEmail && envAdminPassword && envAdminPassword.length >= 8 && envAdminPassword !== 'MY_ADMIN_PASSWORD') {
    const existingAdmin = db
      .prepare('SELECT id, password_hash, role, is_active, email_verified FROM users WHERE email = ?')
      .get(envAdminEmail) as
      | { id: number; password_hash: string; role: string; is_active: number; email_verified: number }
      | undefined;
    if (!existingAdmin) {
      const hash = bcrypt.hashSync(envAdminPassword, 12);
      db.prepare(`
        INSERT INTO users (name, email, password_hash, role, is_active, email_verified, email_verified_at, bio)
        VALUES (?, ?, ?, 'admin', 1, 1, datetime('now'), 'Pengelola utama platform Galeri PPT.')
      `).run(envAdminName, envAdminEmail, hash);
    } else {
      const passwordMatches =
        existingAdmin.password_hash.startsWith('$2') &&
        bcrypt.compareSync(envAdminPassword, existingAdmin.password_hash);
      if (
        !passwordMatches ||
        existingAdmin.role !== 'admin' ||
        existingAdmin.is_active !== 1 ||
        existingAdmin.email_verified !== 1
      ) {
        const nextHash = passwordMatches ? existingAdmin.password_hash : bcrypt.hashSync(envAdminPassword, 12);
        db.prepare(`
          UPDATE users
          SET password_hash = ?,
              role = 'admin',
              is_active = 1,
              email_verified = 1,
              email_verified_at = COALESCE(email_verified_at, datetime('now'))
          WHERE id = ?
        `).run(nextHash, existingAdmin.id);
      }
    }
  }

  // 5. Pastikan ada profil kurator publik untuk presentasi contoh bawaan (non-login showcase profile)
  let curator = db.prepare("SELECT id FROM users WHERE email = 'kurator@galerippt.id'").get() as { id: number } | undefined;
  if (!curator) {
    const res = db.prepare(`
      INSERT INTO users (name, email, password_hash, role, is_active, email_verified, bio)
      VALUES ('Tim Kurasi Galeri PPT', 'kurator@galerippt.id', '!LOCKED_CURATOR_PROFILE', 'user', 0, 1, 'Tim editorial kurasi template dan materi presentasi unggulan.')
    `).run();
    curator = { id: Number(res.lastInsertRowid) };
  }

  // 6. Seed Presentasi Contoh (jika tabel presentations masih kosong)
  const presCountRow = db.prepare('SELECT COUNT(*) as count FROM presentations').get() as { count: number };
  if (presCountRow.count === 0) {
    const sampleDecks = [
      {
        title: 'Strategi Transformasi Bisnis & Ekspansi Pasar 2026',
        category: 'Bisnis',
        description: 'Kerangka kerja strategis untuk ekspansi regional, optimalisasi unit ekonomi, serta pemetaan KPI eksekutif kuartal demi kuartal.',
        thumbnail: '/src/assets/images/thumb_business_strategy_1796604269383.jpg',
        is_featured: 1,
        views: 428,
        downloads: 184,
        tags: ['Strategi', 'Pitch Deck', 'Eksekutif'],
        slides: [
          {
            title: 'Strategi Transformasi Bisnis 2026',
            bullets: ['Peta jalan pertumbuhan berkelanjutan dan efisiensi operasional lintas divisi.', 'Disusun untuk tinjauan dewan direksi dan pemangku kepentingan utama.'],
          },
          {
            title: 'Ringkasan Eksekutif & Fokus Kuartal',
            bullets: ['Peningkatan retensi pelanggan sebesar 24% melalui otomasi layanan.', 'Ekspansi 3 wilayah distribusi baru dengan belanja modal terukur.', 'Target margin operasional bersih mencapai 18,5% pada Q4.'],
          },
          {
            title: 'Analisis Struktur Biaya & Unit Ekonomi',
            bullets: ['Rasio LTV terhadap CAC meningkat dari 3,1x menjadi 4,4x.', 'Konsolidasi vendor teknologi memangkas biaya infrastruktur 16%.'],
          },
          {
            title: 'Rencana Aksi 90 Hari Pertama',
            bullets: ['Minggu 1–4: Audit proses inti dan penentuan baseline metrik.', 'Minggu 5–8: Peluncuran program percontohan di dua pasar prioritas.', 'Minggu 9–12: Evaluasi capaian dan penskalaan nasional.'],
          },
        ],
      },
      {
        title: 'Arsitektur Sistem AI Terdistribusi & Observabilitas Modern',
        category: 'Teknologi',
        description: 'Panduan teknis membangun pipeline inferensi berlatensi rendah, manajemen antrean model, dan pemantauan metrik layanan secara real-time.',
        thumbnail: '/src/assets/images/thumb_ai_technology_1796604271041.jpg',
        is_featured: 1,
        views: 615,
        downloads: 293,
        tags: ['Arsitektur', 'AI Engineering', 'Cloud'],
        slides: [
          {
            title: 'Arsitektur Sistem AI Terdistribusi',
            bullets: ['Desain layanan inferensi tangguh dengan pemrosesan paralel dan observabilitas penuh.', 'Studi kasus implementasi produksi pada beban tinggi.'],
          },
          {
            title: 'Topologi Gateway & Orkestrasi',
            bullets: ['Pemisahan jalur sinkron dan asinkron untuk menjaga SLA p99 di bawah 220ms.', 'Rate limiting adaptif berbasis kuota tenant dan prioritas beban kerja.'],
          },
          {
            title: 'Telemetri & Deteksi Anomali',
            bullets: ['Pelacakan terdistribusi OpenTelemetry dari edge ke GPU worker.', 'Peringatan otomatis saat drift akurasi atau lonjakan latensi terjadi.'],
          },
        ],
      },
      {
        title: 'Metodologi Riset Akademik & Penulisan Karya Ilmiah Terstruktur',
        category: 'Pendidikan',
        description: 'Modul perkuliahan komprehensif tentang perumusan masalah riset, tinjauan pustaka sistematis, hingga penyusunan argumen berbasis bukti.',
        thumbnail: '/src/assets/images/thumb_education_research_1796604270181.jpg',
        is_featured: 1,
        views: 512,
        downloads: 341,
        tags: ['Akademik', 'Metodologi', 'Perkuliahan'],
        slides: [
          {
            title: 'Metodologi Riset Akademik Terstruktur',
            bullets: ['Panduan langkah demi langkah bagi mahasiswa tingkat akhir dan peneliti pemula.', 'Mencakup pendekatan kuantitatif, kualitatif, dan campuran.'],
          },
          {
            title: 'Merumuskan Pertanyaan Penelitian yang Tajam',
            bullets: ['Menggunakan kerangka PICO dan pemetaan celah literatur 5 tahun terakhir.', 'Menghindari rumusan masalah yang terlalu luas atau tidak terukur.'],
          },
          {
            title: 'Validitas Data & Etika Publikasi',
            bullets: ['Triangulasi sumber data dan dokumentasi instrumen uji.', 'Kepatuhan sitasi, transparansi dataset, serta pencegahan bias analisis.'],
          },
        ],
      },
      {
        title: 'Fondasi Design System & Grid Tipografi untuk Produk Digital',
        category: 'Desain',
        description: 'Dokumentasi standar token warna, skala tipografi Swiss grid, komponen aksesibel WCAG AA, serta kolaborasi antara desainer dan engineer.',
        thumbnail: '/src/assets/images/thumb_design_system_1796604270047.jpg',
        is_featured: 0,
        views: 349,
        downloads: 162,
        tags: ['Design System', 'UI/UX', 'Tipografi'],
        slides: [
          {
            title: 'Fondasi Design System Skala Enterprise',
            bullets: ['Menjaga konsistensi visual dan kecepatan pengembangan lintas tim produk.'],
          },
          {
            title: 'Token Semantik & Kontras Aksesibilitas',
            bullets: ['Pemetaan token permukaan, batas, dan aksen untuk mode terang dan gelap.', 'Rasio kontras minimum 4.5:1 untuk seluruh teks antarmuka utama.'],
          },
          {
            title: 'Ritme Spasial & Sistem Grid',
            bullets: ['Skala kelipatan 4px/8px untuk keselarasan optik di desktop maupun seluler.'],
          },
        ],
      },
      {
        title: 'Inovasi Layanan Kesehatan Digital & Analitik Klinis Terpadu',
        category: 'Kesehatan',
        description: 'Paparan implementasi rekam medis elektronik interoperabel, protokol keamanan data pasien, dan dasbor pemantauan triase klinis.',
        thumbnail: '/src/assets/images/thumb_health_medical_1796604271251.jpg',
        is_featured: 0,
        views: 274,
        downloads: 118,
        tags: ['Kesehatan', 'Analitik Klinis', 'Telemedis'],
        slides: [
          {
            title: 'Inovasi Layanan Kesehatan Digital',
            bullets: ['Integrasi data klinis lintas fasilitas kesehatan menggunakan standar FHIR.'],
          },
          {
            title: 'Keamanan Privasi & Kepatuhan Data Medis',
            bullets: ['Enkripsi end-to-end dan kontrol akses berbasis peran tenaga medis.', 'Jejak audit lengkap untuk setiap pembacaan rekam medis pasien.'],
          },
        ],
      },
    ];

    const getCatId = db.prepare('SELECT id FROM categories WHERE name = ?');
    const insertPres = db.prepare(`
      INSERT INTO presentations (
        user_id, category_id, title, slug, description,
        file_name, file_path, file_size, mime_type,
        thumbnail_path, slides_json, slide_count,
        visibility, moderation_status, is_featured, view_count, download_count
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'public', 'approved', ?, ?, ?)
    `);
    const insertTag = db.prepare('INSERT OR IGNORE INTO tags (name, slug) VALUES (?, ?)');
    const getTag = db.prepare('SELECT id FROM tags WHERE slug = ?');
    const insertPresTag = db.prepare('INSERT OR IGNORE INTO presentation_tags (presentation_id, tag_id) VALUES (?, ?)');

    for (const deck of sampleDecks) {
      const cat = getCatId.get(deck.category) as { id: number } | undefined;
      if (!cat) continue;
      const slug = slugify(deck.title);
      const safeFileName = `${slug}.pptx`;
      const diskPath = path.resolve(PATHS.UPLOADS_DIR, safeFileName);
      const fileSize = createSeedPptxFile(diskPath, deck.title, deck.slides);

      const slidesPayload = deck.slides.map((s, idx) => ({
        index: idx + 1,
        title: s.title,
        body: s.bullets,
      }));

      const res = insertPres.run(
        curator.id,
        cat.id,
        deck.title,
        slug,
        deck.description,
        safeFileName,
        safeFileName,
        fileSize,
        'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        deck.thumbnail,
        JSON.stringify(slidesPayload),
        slidesPayload.length,
        deck.is_featured,
        deck.views,
        deck.downloads
      );
      const presId = Number(res.lastInsertRowid);

      for (const t of deck.tags) {
        const tSlug = slugify(t);
        insertTag.run(t, tSlug);
        const tagRow = getTag.get(tSlug) as { id: number };
        insertPresTag.run(presId, tagRow.id);
      }
    }
  }
}
