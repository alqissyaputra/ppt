import 'dotenv/config';
import './server/env.ts';
import fs from 'fs';
import path from 'path';
import express from 'express';
import helmet from 'helmet';
import { initSchema, PATHS } from './server/db.ts';
import { runSeed } from './server/seed.ts';
import { attachOptionalUser } from './server/middleware/auth.ts';
import authRoutes from './server/routes/auth.ts';
import publicRoutes from './server/routes/public.ts';
import presentationRoutes from './server/routes/presentations.ts';
import adminRoutes from './server/routes/admin.ts';

async function startServer() {
  initSchema();
  await runSeed();

  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.set('trust proxy', 1);

  // Header keamanan (izinkan iframe AI Studio preview sambil menjaga proteksi XSS/MIME sniffing)
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
      frameguard: false,
    })
  );

  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true }));
  app.use(attachOptionalUser);

  // Penyajian media thumbnail & PDF preview yang aman (terbatas ke direktori media yang diizinkan)
  app.get('/api/media/thumbnails/:file', (req, res) => {
    const fileName = path.basename(String(req.params.file || ''));
    const fullPath = path.resolve(PATHS.THUMBNAILS_DIR, fileName);
    if (!fullPath.startsWith(PATHS.THUMBNAILS_DIR + path.sep) || !fs.existsSync(fullPath)) {
      res.status(404).end();
      return;
    }
    res.sendFile(fullPath);
  });

  app.get('/api/media/previews/:file', (req, res) => {
    const fileName = path.basename(String(req.params.file || ''));
    const fullPath = path.resolve(PATHS.PREVIEWS_DIR, fileName);
    if (!fullPath.startsWith(PATHS.PREVIEWS_DIR + path.sep) || !fs.existsSync(fullPath)) {
      res.status(404).end();
      return;
    }
    res.sendFile(fullPath);
  });

  // Rute API Utama
  app.use('/api/auth', authRoutes);
  app.use('/api/public', publicRoutes);
  app.use('/api/presentations', presentationRoutes);
  app.use('/api/admin', adminRoutes);

  // Integrasi Vite Middleware di dev atau static dist/ di produksi
  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    const assetsDir = path.resolve(distDir, 'assets');
    app.get('*/assets/:file', (req, res, next) => {
      const fileName = path.basename(String(req.params.file || ''));
      const fullPath = path.resolve(assetsDir, fileName);
      if (fullPath.startsWith(assetsDir + path.sep) && fs.existsSync(fullPath)) {
        res.sendFile(fullPath);
        return;
      }
      next();
    });
    app.use(express.static(distDir));
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'Endpoint API tidak ditemukan.' });
        return;
      }
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Galeri PPT berjalan di http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Gagal memulai server Galeri PPT:', err);
  process.exit(1);
});
