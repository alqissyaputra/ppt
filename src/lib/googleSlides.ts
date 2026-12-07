import type { SlideItem } from '../types';

export interface ParsedGoogleSlidesUrl {
  isPublished: boolean;
  id: string;
  externalUrl: string;
  embedUrl: string;
  exportUrl: string | null;
}

export interface DriveSlideFile {
  id: string;
  name: string;
  modifiedTime?: string;
  webViewLink?: string;
  thumbnailLink?: string;
}

export interface GoogleSlidesDeckDetails {
  presentationId: string;
  title: string;
  slideCount: number;
  slides: SlideItem[];
}

export class GoogleWorkspaceAuthError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export function parseGoogleSlidesUrl(rawUrl: string): ParsedGoogleSlidesUrl | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || parsed.hostname !== 'docs.google.com') {
      return null;
    }

    const pubMatch = parsed.pathname.match(/^\/presentation\/d\/e\/([a-zA-Z0-9_-]{10,160})/);
    if (pubMatch) {
      const pubId = pubMatch[1];
      return {
        isPublished: true,
        id: pubId,
        externalUrl: `https://docs.google.com/presentation/d/e/${pubId}/pub?start=false&loop=false&delayms=3000`,
        embedUrl: `https://docs.google.com/presentation/d/e/${pubId}/pubembed?start=false&loop=false&delayms=3000`,
        exportUrl: null,
      };
    }

    const stdMatch = parsed.pathname.match(/^\/presentation\/d\/([a-zA-Z0-9_-]{10,128})/);
    if (stdMatch) {
      const docId = stdMatch[1];
      return {
        isPublished: false,
        id: docId,
        externalUrl: `https://docs.google.com/presentation/d/${docId}/view`,
        embedUrl: `https://docs.google.com/presentation/d/${docId}/embed?start=false&loop=false&delayms=3000`,
        exportUrl: `https://docs.google.com/presentation/d/${docId}/export/pptx`,
      };
    }

    return null;
  } catch {
    return null;
  }
}

export async function listDrivePresentations(
  accessToken: string,
  searchQuery = ''
): Promise<DriveSlideFile[]> {
  const trimmed = searchQuery.trim().replace(/'/g, "\\'");
  const qParts = [
    "mimeType='application/vnd.google-apps.presentation'",
    'trashed=false',
  ];
  if (trimmed) {
    qParts.push(`name contains '${trimmed}'`);
  }

  const params = new URLSearchParams({
    q: qParts.join(' and '),
    pageSize: '20',
    orderBy: 'modifiedTime desc',
    fields: 'files(id,name,modifiedTime,webViewLink,thumbnailLink)',
  });

  const res = await fetch(`https://www.googleapis.com/drive/v3/files?${params.toString()}`, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (res.status === 401 || res.status === 403) {
    throw new GoogleWorkspaceAuthError(
      'Sesi izin Google Drive kedaluwarsa atau belum diberikan. Silakan masuk ulang dengan Google.',
      res.status
    );
  }
  if (!res.ok) {
    throw new Error(`Gagal memuat daftar Google Slides (${res.status}).`);
  }

  const data = (await res.json()) as { files?: DriveSlideFile[] };
  return Array.isArray(data.files) ? data.files : [];
}

interface RawSlidesApiResponse {
  presentationId?: string;
  title?: string;
  slides?: Array<{
    pageElements?: Array<{
      shape?: {
        text?: {
          textElements?: Array<{
            textRun?: { content?: string };
          }>;
        };
      };
    }>;
  }>;
}

export async function fetchGoogleSlidesPresentation(
  accessToken: string,
  presentationId: string
): Promise<GoogleSlidesDeckDetails> {
  const res = await fetch(
    `https://slides.googleapis.com/v1/presentations/${encodeURIComponent(presentationId)}`,
    {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    }
  );

  if (res.status === 401 || res.status === 403) {
    throw new GoogleWorkspaceAuthError(
      'Sesi izin Google Slides kedaluwarsa atau belum diberikan. Silakan masuk ulang dengan Google.',
      res.status
    );
  }
  if (!res.ok) {
    throw new Error(`Gagal membaca detail slide dari Google Slides (${res.status}).`);
  }

  const data = (await res.json()) as RawSlidesApiResponse;
  const rawSlides = Array.isArray(data.slides) ? data.slides : [];
  const extractedSlides: SlideItem[] = rawSlides.map((slide, idx) => {
    const lines: string[] = [];
    for (const el of slide.pageElements || []) {
      const textElements = el.shape?.text?.textElements || [];
      const joined = textElements
        .map((te) => te.textRun?.content || '')
        .join('')
        .trim();
      if (joined) {
        for (const line of joined.split(/\r?\n/)) {
          const clean = line.trim();
          if (clean) lines.push(clean);
        }
      }
    }
    const [firstLine, ...rest] = lines;
    return {
      index: idx + 1,
      title: (firstLine || `Slide ${idx + 1}`).slice(0, 140),
      body: rest.slice(0, 8).map((item) => item.slice(0, 300)),
    };
  });

  return {
    presentationId: data.presentationId || presentationId,
    title: (data.title || '').trim(),
    slideCount: Math.max(1, extractedSlides.length),
    slides: extractedSlides,
  };
}
