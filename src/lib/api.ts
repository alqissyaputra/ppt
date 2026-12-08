// Token autentikasi hanya disimpan di memori JS (tidak di localStorage/sessionStorage)
let memoryToken: string | null = null;
const API_BASE = (import.meta.env.VITE_API_BASE || '').trim().replace(/\/+$/, '');

export function resolveApiUrl(url: string): string {
  if (/^https?:\/\//i.test(url)) return url;
  return API_BASE ? `${API_BASE}${url.startsWith('/') ? url : `/${url}`}` : url;
}

export function setMemoryToken(token: string | null): void {
  memoryToken = token;
}

export function getMemoryToken(): string | null {
  return memoryToken;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  data?: Record<string, unknown>;

  constructor(message: string, status: number, code?: string, data?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

export async function apiFetch<T>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers || {});
  headers.set('X-Requested-With', 'XMLHttpRequest');

  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  if (memoryToken) {
    headers.set('Authorization', `Bearer ${memoryToken}`);
  }

  const res = await fetch(resolveApiUrl(url), {
    ...options,
    headers,
    credentials: 'include',
  });

  const contentType = res.headers.get('content-type') || '';
  const isJson = contentType.includes('application/json');
  const data = isJson ? await res.json() : null;

  if (!res.ok) {
    if (
      !isJson &&
      (res.status === 404 || res.status === 405 || res.status === 501 || res.status >= 502)
    ) {
      throw new ApiError(
        'Layanan backend API tidak tersedia pada host statis ini.',
        res.status,
        'BACKEND_UNAVAILABLE'
      );
    }
    throw new ApiError(
      data?.error || `Permintaan gagal (${res.status})`,
      res.status,
      data?.code,
      data && typeof data === 'object' ? (data as Record<string, unknown>) : undefined
    );
  }

  if (!isJson || data === null) {
    throw new ApiError(
      'Layanan backend API tidak tersedia pada host ini.',
      503,
      'BACKEND_UNAVAILABLE'
    );
  }

  return data as T;
}

export function uploadWithProgress<T>(
  url: string,
  formData: FormData,
  onProgress: (percent: number) => void
): Promise<T> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', resolveApiUrl(url), true);
    xhr.withCredentials = true;
    xhr.setRequestHeader('X-Requested-With', 'XMLHttpRequest');
    if (memoryToken) {
      xhr.setRequestHeader('Authorization', `Bearer ${memoryToken}`);
    }

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        const pct = Math.round((event.loaded / event.total) * 100);
        onProgress(pct);
      }
    };

    xhr.onload = () => {
      try {
        const json = JSON.parse(xhr.responseText || '{}');
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(json as T);
        } else {
          reject(new ApiError(json.error || 'Gagal mengunggah file.', xhr.status, json.code));
        }
      } catch {
        reject(new ApiError('Respons server tidak valid saat mengunggah.', xhr.status));
      }
    };

    xhr.onerror = () => {
      reject(new ApiError('Koneksi jaringan terputus saat mengunggah file.', 0));
    };

    xhr.send(formData);
  });
}
