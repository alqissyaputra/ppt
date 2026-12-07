export interface ParsedGoogleSlidesUrl {
  isPublished: boolean;
  id: string;
  externalUrl: string;
  embedUrl: string;
  exportUrl: string | null;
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
