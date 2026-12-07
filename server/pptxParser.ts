import fs from 'fs';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import AdmZip from 'adm-zip';
import { PATHS } from './db.ts';

const execFileAsync = promisify(execFile);

export interface ExtractedSlide {
  index: number;
  title: string;
  body: string[];
  notes?: string;
  accentColor?: string;
}

export interface PptxExtractionResult {
  slideCount: number;
  slides: ExtractedSlide[];
  thumbnailPath: string | null;
  pdfPreviewPath: string | null;
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, num) => String.fromCharCode(Number(num)));
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Buat SVG thumbnail otomatis dari konten Slide 1 apabila PPTX tidak menyertakan docProps/thumbnail.jpeg
 * atau server belum memiliki LibreOffice.
 */
function generateSlideSvgThumbnail(
  baseName: string,
  title: string,
  subtitleLines: string[],
  slideCount: number
): string {
  const safeTitle = escapeXml((title || 'Presentasi PowerPoint').slice(0, 56));
  const safeLine1 = escapeXml((subtitleLines[0] || 'Materi presentasi siap pratinjau dan diunduh').slice(0, 72));
  const safeLine2 = escapeXml((subtitleLines[1] || `${slideCount} Slide`).slice(0, 72));

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="720" viewBox="0 0 960 720">
  <defs>
    <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#0f172a"/>
      <stop offset="100%" stop-color="#1e3a8a"/>
    </linearGradient>
  </defs>
  <rect width="960" height="720" fill="url(#bg)"/>
  <rect x="48" y="48" width="864" height="624" rx="20" fill="#ffffff" fill-opacity="0.06" stroke="#ffffff" stroke-opacity="0.16"/>
  <rect x="88" y="112" width="76" height="6" rx="3" fill="#38bdf8"/>
  <text x="88" y="210" fill="#f8fafc" font-family="Plus Jakarta Sans, Arial, sans-serif" font-size="42" font-weight="700">${safeTitle}</text>
  <text x="88" y="286" fill="#cbd5e1" font-family="DM Sans, Arial, sans-serif" font-size="24">${safeLine1}</text>
  <text x="88" y="330" fill="#94a3b8" font-family="DM Sans, Arial, sans-serif" font-size="20">${safeLine2}</text>
  <rect x="88" y="540" width="784" height="1" fill="#ffffff" fill-opacity="0.15"/>
  <text x="88" y="588" fill="#94a3b8" font-family="JetBrains Mono, monospace" font-size="18">SLIDE 01 / ${String(slideCount).padStart(2, '0')}</text>
</svg>`;

  const fileName = `${baseName}-thumb.svg`;
  const targetPath = path.resolve(PATHS.THUMBNAILS_DIR, fileName);
  fs.writeFileSync(targetPath, svg, 'utf8');
  return `/api/media/thumbnails/${fileName}`;
}

export function generateGoogleSlidesThumbnail(baseName: string, title: string): string {
  const safeTitle = escapeXml((title || 'Google Slides').slice(0, 56));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="720" viewBox="0 0 960 720">
  <defs>
    <linearGradient id="gsBg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#0f172a"/>
      <stop offset="100%" stop-color="#92400e"/>
    </linearGradient>
  </defs>
  <rect width="960" height="720" fill="url(#gsBg)"/>
  <rect x="48" y="48" width="864" height="624" rx="20" fill="#ffffff" fill-opacity="0.06" stroke="#ffffff" stroke-opacity="0.18"/>
  <rect x="88" y="112" width="76" height="6" rx="3" fill="#f59e0b"/>
  <text x="88" y="164" fill="#fcd34d" font-family="JetBrains Mono, monospace" font-size="18">GOOGLE SLIDES</text>
  <text x="88" y="242" fill="#f8fafc" font-family="Plus Jakarta Sans, Arial, sans-serif" font-size="42" font-weight="700">${safeTitle}</text>
  <text x="88" y="314" fill="#e2e8f0" font-family="DM Sans, Arial, sans-serif" font-size="22">Pratinjau interaktif langsung melalui tautan Google Slides</text>
  <rect x="88" y="540" width="784" height="1" fill="#ffffff" fill-opacity="0.16"/>
  <text x="88" y="588" fill="#cbd5e1" font-family="JetBrains Mono, monospace" font-size="18">EMBED READY</text>
</svg>`;
  const fileName = `${baseName}-gs-thumb.svg`;
  const targetPath = path.resolve(PATHS.THUMBNAILS_DIR, fileName);
  fs.writeFileSync(targetPath, svg, 'utf8');
  return `/api/media/thumbnails/${fileName}`;
}

/**
 * Ekstrak teks paragraf dari XML slide OOXML (<a:p> ... <a:t>)
 */
function extractParagraphsFromSlideXml(xml: string): string[] {
  const paragraphs: string[] = [];
  const pMatches = xml.match(/<a:p\b[^>]*>[\s\S]*?<\/a:p>/g) || [];

  for (const pBlock of pMatches) {
    const tMatches = pBlock.match(/<a:t\b[^>]*>([\s\S]*?)<\/a:t>/g) || [];
    const line = tMatches
      .map((tTag) => decodeXmlEntities(tTag.replace(/<\/?a:t[^>]*>/g, '')))
      .join('')
      .trim();
    if (line.length > 0) {
      paragraphs.push(line);
    }
  }
  return paragraphs;
}

/**
 * Opsional: Konversi ke PDF menggunakan LibreOffice Headless jika tersedia di sistem operasi.
 */
async function tryLibreOfficePdfConversion(
  filePath: string,
  baseName: string
): Promise<string | null> {
  const sofficeBin = process.env.LIBREOFFICE_BIN || 'soffice';
  try {
    await execFileAsync(sofficeBin, ['--version'], { timeout: 3000 });
    await execFileAsync(
      sofficeBin,
      ['--headless', '--convert-to', 'pdf', '--outdir', PATHS.PREVIEWS_DIR, filePath],
      { timeout: 25000 }
    );
    const expectedPdf = path.resolve(
      PATHS.PREVIEWS_DIR,
      `${path.basename(filePath, path.extname(filePath))}.pdf`
    );
    const finalPdfName = `${baseName}.pdf`;
    const finalPdfPath = path.resolve(PATHS.PREVIEWS_DIR, finalPdfName);
    if (fs.existsSync(expectedPdf)) {
      if (expectedPdf !== finalPdfPath) {
        fs.renameSync(expectedPdf, finalPdfPath);
      }
      return `/api/media/previews/${finalPdfName}`;
    }
  } catch {
    // LibreOffice tidak terpasang di lingkungan saat ini; gunakan ekstraksi OOXML bawaan.
  }
  return null;
}

/**
 * Proses file PPT / PPTX yang diunggah:
 * 1. Deteksi LibreOffice untuk konversi PDF (jika tersedia)
 * 2. Ekstrak thumbnail asli (docProps/thumbnail.jpeg) dan seluruh slide dari arsip PPTX
 * 3. Buat thumbnail SVG otomatis apabila tidak ada gambar thumbnail tersemat
 */
export async function processPresentationFile(
  filePath: string,
  fallbackTitle: string,
  baseName: string
): Promise<PptxExtractionResult> {
  const ext = path.extname(filePath).toLowerCase();
  const pdfPreviewPath = await tryLibreOfficePdfConversion(filePath, baseName);

  let thumbnailPath: string | null = null;
  const slides: ExtractedSlide[] = [];

  if (ext === '.pptx') {
    try {
      const zip = new AdmZip(filePath);
      const entries = zip.getEntries();

      // 1. Cek thumbnail bawaan PowerPoint di docProps/thumbnail.*
      const thumbEntry = entries.find((e) =>
        /^docProps\/thumbnail\.(jpe?g|png)$/i.test(e.entryName)
      );
      if (thumbEntry) {
        const thumbExt = path.extname(thumbEntry.entryName).toLowerCase() || '.jpg';
        const thumbFileName = `${baseName}-thumb${thumbExt}`;
        fs.writeFileSync(
          path.resolve(PATHS.THUMBNAILS_DIR, thumbFileName),
          thumbEntry.getData()
        );
        thumbnailPath = `/api/media/thumbnails/${thumbFileName}`;
      }

      // 2. Ekstrak seluruh slide XML secara berurutan
      const slideEntries = entries
        .filter((e) => /^ppt\/slides\/slide\d+\.xml$/i.test(e.entryName))
        .sort((a, b) => {
          const numA = Number(a.entryName.match(/slide(\d+)\.xml/i)?.[1] || 0);
          const numB = Number(b.entryName.match(/slide(\d+)\.xml/i)?.[1] || 0);
          return numA - numB;
        });

      for (let i = 0; i < slideEntries.length; i++) {
        const xml = slideEntries[i].getData().toString('utf8');
        const lines = extractParagraphsFromSlideXml(xml);
        const title = lines[0] || `Slide ${i + 1}`;
        const body = lines.slice(1);

        // Cek catatan pembicara (speaker notes)
        let notes: string | undefined;
        const slideNum = slideEntries[i].entryName.match(/slide(\d+)\.xml/i)?.[1];
        if (slideNum) {
          const noteEntry = entries.find(
            (e) => e.entryName === `ppt/notesSlides/notesSlide${slideNum}.xml`
          );
          if (noteEntry) {
            const noteLines = extractParagraphsFromSlideXml(
              noteEntry.getData().toString('utf8')
            ).filter((l) => !/^\d+$/.test(l));
            if (noteLines.length > 0) {
              notes = noteLines.join(' ');
            }
          }
        }

        slides.push({
          index: i + 1,
          title,
          body,
          notes,
        });
      }
    } catch {
      // Fallback aman apabila struktur XML tidak standar
    }
  }

  if (slides.length === 0) {
    slides.push({
      index: 1,
      title: fallbackTitle,
      body: [
        ext === '.ppt'
          ? 'Format biner PowerPoint 97-2003 (.ppt) siap diunduh.'
          : 'Dokumen presentasi siap diunduh dan ditinjau.',
      ],
    });
  }

  if (!thumbnailPath) {
    thumbnailPath = generateSlideSvgThumbnail(
      baseName,
      slides[0]?.title || fallbackTitle,
      slides[0]?.body || [],
      slides.length
    );
  }

  return {
    slideCount: slides.length,
    slides,
    thumbnailPath,
    pdfPreviewPath,
  };
}

/**
 * Generator file .pptx valid minimal untuk data seed awal sehingga tombol "Unduh PPT"
 * menghasilkan file PowerPoint asli yang bisa dibuka di Microsoft PowerPoint / LibreOffice / Google Slides.
 */
export function createSeedPptxFile(
  targetFilePath: string,
  deckTitle: string,
  slides: Array<{ title: string; bullets: string[] }>
): number {
  const zip = new AdmZip();

  const slideOverrides = slides
    .map(
      (_, i) =>
        `<Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`
    )
    .join('\n  ');

  zip.addFile(
    '[Content_Types].xml',
    Buffer.from(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
  ${slideOverrides}
</Types>`)
  );

  zip.addFile(
    '_rels/.rels',
    Buffer.from(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>
</Relationships>`)
  );

  const sldIdLst = slides
    .map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 1}"/>`)
    .join('');

  zip.addFile(
    'ppt/presentation.xml',
    Buffer.from(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:sldIdLst>${sldIdLst}</p:sldIdLst>
  <p:sldSz cx="9144000" cy="6858000" type="screen4x3"/>
  <p:notesSz cx="6858000" cy="9144000"/>
</p:presentation>`)
  );

  const presRels = slides
    .map(
      (_, i) =>
        `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${i + 1}.xml"/>`
    )
    .join('\n  ');

  zip.addFile(
    'ppt/_rels/presentation.xml.rels',
    Buffer.from(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${presRels}
</Relationships>`)
  );

  slides.forEach((slide, i) => {
    const bulletParagraphs = slide.bullets
      .map(
        (b) => `<a:p><a:r><a:rPr lang="id-ID" sz="2000"/><a:t>${escapeXml(b)}</a:t></a:r></a:p>`
      )
      .join('');

    zip.addFile(
      `ppt/slides/slide${i + 1}.xml`,
      Buffer.from(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld>
    <p:spTree>
      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
      <p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>
      <p:sp>
        <p:nvSpPr><p:cNvPr id="2" name="Title"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr/></p:nvSpPr>
        <p:spPr><a:xfrm><a:off x="609600" y="457200"/><a:ext cx="7924800" cy="1143000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>
        <p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="id-ID" sz="3200" b="1"/><a:t>${escapeXml(slide.title)}</a:t></a:r></a:p></p:txBody>
      </p:sp>
      <p:sp>
        <p:nvSpPr><p:cNvPr id="3" name="Content"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr/></p:nvSpPr>
        <p:spPr><a:xfrm><a:off x="609600" y="1828800"/><a:ext cx="7924800" cy="4114800"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>
        <p:txBody><a:bodyPr/><a:lstStyle/>${bulletParagraphs}</p:txBody>
      </p:sp>
    </p:spTree>
  </p:cSld>
</p:sld>`)
    );
  });

  zip.writeZip(targetFilePath);
  const stat = fs.statSync(targetFilePath);
  return stat.size;
}
