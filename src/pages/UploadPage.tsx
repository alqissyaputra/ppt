import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  FileUp,
  FolderSearch,
  Link2,
  Loader2,
  Presentation as PresentationIcon,
  RefreshCw,
  Search,
  UploadCloud,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { ApiError, apiFetch, uploadWithProgress } from '../lib/api';
import {
  fetchGoogleSlidesPresentation,
  GoogleWorkspaceAuthError,
  listDrivePresentations,
  parseGoogleSlidesUrl,
  type DriveSlideFile,
} from '../lib/googleSlides';
import {
  fetchPublicCategoriesFromFirestore,
  syncPresentationToFirestore,
} from '../lib/firestoreSync';
import { formatBytes, formatDateId } from '../lib/theme';
import { GoogleSignInButton } from '../components/GoogleSignInButton';
import type { Category, Presentation, SlideItem } from '../types';

type SubmissionMode = 'upload' | 'google_slides';

export function UploadPage() {
  const {
    user,
    googleAccessToken,
    settings,
    openAuthModal,
    signInWithGoogle,
    clearGoogleToken,
    navigate,
    notify,
  } = useApp();
  const [categories, setCategories] = useState<Category[]>([]);
  const [mode, setMode] = useState<SubmissionMode>('upload');
  const [file, setFile] = useState<File | null>(null);
  const [slidesUrl, setSlidesUrl] = useState('');
  const [importedSlides, setImportedSlides] = useState<SlideItem[]>([]);
  const [driveFiles, setDriveFiles] = useState<DriveSlideFile[]>([]);
  const [driveSearch, setDriveSearch] = useState('');
  const [driveLoading, setDriveLoading] = useState(false);
  const [driveConnecting, setDriveConnecting] = useState(false);
  const [importingSlideId, setImportingSlideId] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [categoryId, setCategoryId] = useState<number>(0);
  const [tags, setTags] = useState('');
  const [visibility, setVisibility] = useState<'public' | 'private'>('public');
  const [progress, setProgress] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void (async () => {
      try {
        const res = await apiFetch<{ categories: Category[] }>('/api/public/categories');
        setCategories(res.categories);
        if (res.categories.length > 0) {
          setCategoryId(res.categories[0].id);
        }
      } catch {
        const fbCats = await fetchPublicCategoriesFromFirestore();
        if (fbCats.length > 0) {
          setCategories(fbCats);
          setCategoryId(fbCats[0].id);
        }
      }
    })();
  }, []);

  const loadDriveSlides = useCallback(
    async (token: string, query = '') => {
      setDriveLoading(true);
      setErrorMsg(null);
      try {
        const files = await listDrivePresentations(token, query);
        setDriveFiles(files);
      } catch (err) {
        if (err instanceof GoogleWorkspaceAuthError) {
          clearGoogleToken();
          setErrorMsg(err.message);
        } else {
          setErrorMsg(
            err instanceof Error ? err.message : 'Gagal memuat file Google Slides dari Drive.'
          );
        }
      } finally {
        setDriveLoading(false);
      }
    },
    [clearGoogleToken]
  );

  useEffect(() => {
    if (mode === 'google_slides' && googleAccessToken) {
      void loadDriveSlides(googleAccessToken, driveSearch);
    }
  }, [mode, googleAccessToken, loadDriveSlides, driveSearch]);

  const handleConnectGoogleWorkspace = async () => {
    setErrorMsg(null);
    setDriveConnecting(true);
    try {
      const token = await signInWithGoogle();
      if (!token) {
        setErrorMsg(
          'Izin akses Google Slides tidak diperoleh. Pastikan Anda menyetujui akses Google Slides dan Drive.'
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menghubungkan akun Google.');
    } finally {
      setDriveConnecting(false);
    }
  };

  const handleSelectDriveSlide = async (driveFile: DriveSlideFile) => {
    const viewUrl = `https://docs.google.com/presentation/d/${driveFile.id}/view`;
    setSlidesUrl(viewUrl);
    if (!title.trim()) {
      setTitle(driveFile.name.slice(0, 150));
    }

    if (!googleAccessToken) return;
    setImportingSlideId(driveFile.id);
    setErrorMsg(null);
    try {
      const details = await fetchGoogleSlidesPresentation(googleAccessToken, driveFile.id);
      if (details.title && !title.trim()) {
        setTitle(details.title.slice(0, 150));
      }
      setImportedSlides(details.slides);
      if (!description.trim() && details.slides.length > 0) {
        const previewTitles = details.slides
          .slice(0, 3)
          .map((s) => s.title)
          .filter(Boolean)
          .join(', ');
        if (previewTitles) {
          setDescription(
            `Presentasi Google Slides (${details.slideCount} slide) yang mencakup: ${previewTitles}.`
          );
        }
      }
      notify(`Berhasil memuat ${details.slideCount} slide dari "${driveFile.name}".`, 'success');
    } catch (err) {
      if (err instanceof GoogleWorkspaceAuthError) {
        clearGoogleToken();
        setErrorMsg(err.message);
      } else {
        notify(
          err instanceof Error ? err.message : 'Pratinjau tautan siap, tetapi detail slide gagal dibaca.',
          'info'
        );
      }
    } finally {
      setImportingSlideId(null);
    }
  };

  const parsedSlides = useMemo(() => parseGoogleSlidesUrl(slidesUrl), [slidesUrl]);

  if (!user) {
    return (
      <div className="mx-auto max-w-xl px-4 py-20 text-center space-y-4">
        <UploadCloud className="w-12 h-12 mx-auto text-[var(--color-primary)]" />
        <h1 className="font-display text-2xl font-bold text-[var(--color-text)]">
          Masuk untuk Menambahkan Presentasi
        </h1>
        <p className="text-sm text-[var(--color-text-muted)]">
          Anda perlu masuk ke akun pengguna terlebih dahulu sebelum mengunggah file .ppt/.pptx atau menambahkan Google Slides ke Galeri PPT.
        </p>
        <div className="flex justify-center gap-3 pt-2">
          <button
            type="button"
            onClick={() => openAuthModal('login')}
            className="rounded-xl bg-[var(--color-primary)] px-5 py-2.5 text-sm font-semibold text-white whitespace-nowrap shrink-0"
          >
            Masuk Sekarang
          </button>
          <button
            type="button"
            onClick={() => openAuthModal('register')}
            className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-5 py-2.5 text-sm font-semibold text-[var(--color-text)] whitespace-nowrap shrink-0"
          >
            Daftar Akun
          </button>
        </div>
      </div>
    );
  }

  const maxMb = settings?.max_upload_mb ?? 25;
  const allowedFormats = (settings?.allowed_formats || '.ppt,.pptx')
    .split(',')
    .map((s) => s.trim().toLowerCase());

  const validateAndSelectFile = (selected: File) => {
    setErrorMsg(null);
    const ext = '.' + (selected.name.split('.').pop() || '').toLowerCase();
    if (!allowedFormats.includes(ext)) {
      setErrorMsg(`Format file tidak didukung. Gunakan format: ${allowedFormats.join(', ')}`);
      return;
    }
    if (selected.size > maxMb * 1024 * 1024) {
      setErrorMsg(`Ukuran file (${formatBytes(selected.size)}) melebihi batas ${maxMb} MB.`);
      return;
    }
    setFile(selected);
    if (!title) {
      setTitle(selected.name.replace(/\.(pptx|ppt)$/i, '').replace(/[_-]+/g, ' '));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (mode === 'google_slides') {
      if (!parsedSlides) {
        setErrorMsg(
          'Masukkan tautan Google Slides yang valid (contoh: https://docs.google.com/presentation/d/...).'
        );
        return;
      }

      setUploading(true);
      try {
        const res = await apiFetch<{
          slug: string;
          moderation_status: string;
          presentation?: Presentation;
          message: string;
        }>('/api/presentations', {
          method: 'POST',
          body: JSON.stringify({
            google_slides_url: slidesUrl.trim(),
            title,
            description,
            category_id: categoryId,
            tags,
            visibility,
            ...(importedSlides.length > 0
              ? { slides: importedSlides, slide_count: importedSlides.length }
              : {}),
          }),
        });

        if (res.presentation) {
          const catHint = categories.find((c) => c.id === res.presentation!.category_id);
          await syncPresentationToFirestore(res.presentation, catHint).catch((err) => {
            console.error('Sinkronisasi PPT ke Cloud gagal:', err);
          });
        }

        notify(res.message, 'success');
        if (res.moderation_status === 'approved') {
          navigate(`/presentasi/${res.slug}`);
        } else {
          navigate('/ppt-saya');
        }
      } catch (err) {
        setErrorMsg(err instanceof ApiError ? err.message : 'Gagal menyimpan tautan Google Slides.');
      } finally {
        setUploading(false);
      }
      return;
    }

    if (!file) {
      setErrorMsg('Pilih file .ppt atau .pptx terlebih dahulu.');
      return;
    }

    setUploading(true);
    setProgress(0);

    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('title', title);
      formData.append('description', description);
      formData.append('category_id', String(categoryId));
      formData.append('tags', tags);
      formData.append('visibility', visibility);

      const res = await uploadWithProgress<{
        slug: string;
        moderation_status: string;
        presentation?: Presentation;
        message: string;
      }>('/api/presentations', formData, setProgress);

      if (res.presentation) {
        const catHint = categories.find((c) => c.id === res.presentation!.category_id);
        await syncPresentationToFirestore(res.presentation, catHint).catch((err) => {
          console.error('Sinkronisasi PPT ke Cloud gagal:', err);
        });
      }

      notify(res.message, 'success');
      if (res.moderation_status === 'approved') {
        navigate(`/presentasi/${res.slug}`);
      } else {
        navigate('/ppt-saya');
      }
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.message : 'Gagal mengunggah presentasi.');
    } finally {
      setUploading(false);
    }
  };

  const canSubmit =
    !uploading && (mode === 'upload' ? Boolean(file) : Boolean(parsedSlides));

  return (
    <div className="mx-auto max-w-3xl px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      <div>
        <h1 className="font-display text-3xl font-bold text-[var(--color-text)]">
          Tambah Presentasi Baru
        </h1>
        <p className="mt-1 text-sm text-[var(--color-text-muted)]">
          Unggah berkas PowerPoint (.ppt / .pptx), pilih langsung dari Google Drive, atau tempel tautan Google Slides.
        </p>
      </div>

      {errorMsg ? (
        <div className="rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 px-4 py-3 text-sm text-rose-700 dark:text-rose-300">
          {errorMsg}
        </div>
      ) : null}

      <form
        onSubmit={handleSubmit}
        className="rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-6 sm:p-8 space-y-6"
      >
        {/* Pengalih Mode: Upload Berkas vs Google Slides */}
        <div className="grid grid-cols-2 gap-2 rounded-xl bg-[var(--color-surface-muted)] p-1.5 border border-[var(--color-border)]">
          <button
            type="button"
            onClick={() => {
              setMode('upload');
              setErrorMsg(null);
            }}
            className={`inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-sm font-semibold transition-colors whitespace-nowrap ${
              mode === 'upload'
                ? 'bg-[var(--color-primary)] text-white shadow-xs'
                : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
            }`}
          >
            <FileUp className="w-4 h-4 shrink-0" />
            <span>Unggah File PPT</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('google_slides');
              setErrorMsg(null);
            }}
            className={`inline-flex items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-sm font-semibold transition-colors whitespace-nowrap ${
              mode === 'google_slides'
                ? 'bg-[var(--color-primary)] text-white shadow-xs'
                : 'text-[var(--color-text-muted)] hover:text-[var(--color-text)]'
            }`}
          >
            <Link2 className="w-4 h-4 shrink-0" />
            <span>Google Slides</span>
          </button>
        </div>

        {mode === 'upload' ? (
          /* Area Drag & Drop */
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              const dropped = e.dataTransfer.files?.[0];
              if (dropped) validateAndSelectFile(dropped);
            }}
            onClick={() => fileInputRef.current?.click()}
            className={`cursor-pointer rounded-2xl border-2 border-dashed p-8 text-center transition-colors ${
              isDragging
                ? 'border-[var(--color-primary)] bg-[var(--color-surface-muted)]'
                : 'border-[var(--color-border)] hover:border-[var(--color-primary)]'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept={allowedFormats.join(',')}
              className="hidden"
              onChange={(e) => {
                const selected = e.target.files?.[0];
                if (selected) validateAndSelectFile(selected);
              }}
            />

            {file ? (
              <div className="space-y-2">
                <CheckCircle2 className="w-10 h-10 mx-auto text-emerald-600 dark:text-emerald-400" />
                <p className="font-display text-base font-semibold text-[var(--color-text)]">
                  {file.name}
                </p>
                <p className="text-xs font-mono text-[var(--color-text-muted)]">
                  {formatBytes(file.size)} &middot; Klik untuk mengganti berkas
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                <FileUp className="w-10 h-10 mx-auto text-[var(--color-primary)]" />
                <p className="font-display text-base font-semibold text-[var(--color-text)]">
                  Seret dan lepas file PowerPoint di sini, atau klik untuk memilih
                </p>
                <p className="text-xs text-[var(--color-text-muted)]">
                  Format yang didukung: {allowedFormats.join(', ')} (Maks. {maxMb} MB)
                </p>
              </div>
            )}
          </div>
        ) : (
          /* Pemilih Google Drive / Slides + Input Link & Pratinjau Langsung */
          <div className="space-y-5 rounded-2xl border border-[var(--color-border)] bg-[var(--color-background)] p-5">
            {/* Panel Impor Google Drive & Google Slides API */}
            <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <FolderSearch className="w-4 h-4 text-[var(--color-primary)] shrink-0" />
                  <span className="text-sm font-semibold text-[var(--color-text)]">
                    Pilih dari Google Slides Saya
                  </span>
                </div>
                {googleAccessToken ? (
                  <button
                    type="button"
                    disabled={driveLoading}
                    onClick={() => void loadDriveSlides(googleAccessToken, driveSearch)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--color-border)] px-3 py-1.5 text-xs font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-muted)] disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${driveLoading ? 'animate-spin' : ''}`} />
                    <span>Muat Ulang</span>
                  </button>
                ) : null}
              </div>

              {!googleAccessToken ? (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                  <p className="text-xs text-[var(--color-text-muted)] leading-relaxed">
                    Masuk dengan Google untuk menelusuri dan memilih presentasi langsung dari akun Google Slides / Drive Anda.
                  </p>
                  <GoogleSignInButton
                    loading={driveConnecting}
                    onClick={() => void handleConnectGoogleWorkspace()}
                    label="Sign in with Google"
                    className="shrink-0"
                  />
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="relative">
                    <Search className="w-4 h-4 text-[var(--color-text-muted)] absolute left-3 top-2.5" />
                    <input
                      type="search"
                      value={driveSearch}
                      onChange={(e) => setDriveSearch(e.target.value)}
                      placeholder="Cari file Google Slides di Drive..."
                      className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-background)] pl-9 pr-3 py-2 text-xs text-[var(--color-text)] focus:border-[var(--color-primary)] focus:outline-none"
                    />
                  </div>

                  {driveLoading ? (
                    <div className="flex items-center gap-2 py-4 text-xs text-[var(--color-text-muted)]">
                      <Loader2 className="w-4 h-4 animate-spin text-[var(--color-primary)]" />
                      <span>Memuat daftar Google Slides dari Google Drive...</span>
                    </div>
                  ) : driveFiles.length === 0 ? (
                    <p className="py-3 text-xs text-[var(--color-text-muted)]">
                      Tidak ditemukan berkas Google Slides pada Google Drive Anda.
                    </p>
                  ) : (
                    <div className="max-h-52 overflow-y-auto divide-y divide-[var(--color-border)] rounded-lg border border-[var(--color-border)]">
                      {driveFiles.map((df) => (
                        <div
                          key={df.id}
                          className="flex items-center justify-between gap-3 px-3.5 py-2.5 bg-[var(--color-background)] hover:bg-[var(--color-surface-muted)]/60"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-[var(--color-text)] truncate">
                              {df.name}
                            </p>
                            {df.modifiedTime ? (
                              <p className="text-[11px] text-[var(--color-text-muted)]">
                                Diubah {formatDateId(df.modifiedTime)}
                              </p>
                            ) : null}
                          </div>
                          <button
                            type="button"
                            disabled={importingSlideId === df.id}
                            onClick={() => void handleSelectDriveSlide(df)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--color-primary)] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50 shrink-0 whitespace-nowrap"
                          >
                            {importingSlideId === df.id ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : null}
                            <span>Pilih</span>
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div>
              <label className="block text-sm font-medium text-[var(--color-text)] mb-1.5">
                Tautan Google Slides
              </label>
              <input
                type="url"
                required
                value={slidesUrl}
                onChange={(e) => {
                  setSlidesUrl(e.target.value);
                  setImportedSlides([]);
                }}
                placeholder="https://docs.google.com/presentation/d/1abc.../edit"
                className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-2.5 text-sm text-[var(--color-text)] focus:border-[var(--color-primary)] focus:outline-none font-mono"
              />
              <p className="mt-2 text-xs text-[var(--color-text-muted)] leading-relaxed">
                Tempel link Google Slides atau pilih dari daftar Drive di atas. Pastikan akses berbagi disetel ke{' '}
                <strong className="text-[var(--color-text)]">Siapa saja yang memiliki link dapat melihat</strong>{' '}
                atau <strong className="text-[var(--color-text)]">Publikasikan ke web</strong> agar pratinjau tampil untuk semua pengunjung.
              </p>
            </div>

            {slidesUrl.trim() && !parsedSlides ? (
              <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 px-4 py-3 text-xs text-amber-800 dark:text-amber-300">
                Format tautan belum dikenali. Gunakan tautan resmi dari{' '}
                <code className="font-mono">https://docs.google.com/presentation/d/...</code>
              </div>
            ) : null}

            {parsedSlides ? (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="w-4 h-4" />
                    Pratinjau Google Slides Siap Ditampilkan
                    {importedSlides.length > 0 ? ` (${importedSlides.length} slide)` : ''}
                  </span>
                  <a
                    href={parsedSlides.externalUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[var(--color-primary)] hover:underline"
                  >
                    <span>Buka Link Asli</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
                <div className="aspect-[16/9] w-full overflow-hidden rounded-xl border border-[var(--color-border)] bg-slate-950">
                  <iframe
                    src={parsedSlides.embedUrl}
                    title="Pratinjau Google Slides"
                    allowFullScreen
                    className="h-full w-full border-0"
                  />
                </div>
              </div>
            ) : (
              <div className="flex items-center gap-3 rounded-xl border border-dashed border-[var(--color-border)] p-4 text-xs text-[var(--color-text-muted)]">
                <PresentationIcon className="w-6 h-6 text-[var(--color-primary)] shrink-0" />
                <span>
                  Pratinjau slide interaktif akan muncul otomatis di sini begitu tautan Google Slides yang valid dipilih atau dimasukkan.
                </span>
              </div>
            )}
          </div>
        )}

        <div className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-[var(--color-text)] mb-1.5">
              Judul Presentasi
            </label>
            <input
              type="text"
              required
              minLength={3}
              maxLength={150}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Contoh: Panduan Strategi Pemasaran Digital 2026"
              className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] px-4 py-2.5 text-sm text-[var(--color-text)] focus:border-[var(--color-primary)] focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-[var(--color-text)] mb-1.5">
                Kategori
              </label>
              <select
                value={categoryId}
                onChange={(e) => setCategoryId(Number(e.target.value))}
                className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] px-3.5 py-2.5 text-sm text-[var(--color-text)] focus:border-[var(--color-primary)] focus:outline-none"
              >
                {categories
                  .filter((c) => !c.parent_id)
                  .flatMap((parent) => [
                    <option key={parent.id} value={parent.id}>
                      {parent.name}
                    </option>,
                    ...categories
                      .filter((sub) => sub.parent_id === parent.id)
                      .map((sub) => (
                        <option key={sub.id} value={sub.id}>
                          &nbsp;&nbsp;&mdash; {sub.name}
                        </option>
                      )),
                  ])}
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-[var(--color-text)] mb-1.5">
                Status Visibilitas
              </label>
              <select
                value={visibility}
                onChange={(e) => setVisibility(e.target.value as 'public' | 'private')}
                className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] px-3.5 py-2.5 text-sm text-[var(--color-text)] focus:border-[var(--color-primary)] focus:outline-none"
              >
                <option value="public">Publik (Tampil di Galeri)</option>
                <option value="private">Privat (Hanya dapat dilihat sendiri)</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-[var(--color-text)] mb-1.5">
              Tag Topik (pisahkan dengan koma)
            </label>
            <input
              type="text"
              value={tags}
              onChange={(e) => setTags(e.target.value)}
              placeholder="Contoh: Strategi, Pemasaran, Q1"
              className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] px-4 py-2.5 text-sm text-[var(--color-text)] focus:border-[var(--color-primary)] focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-[var(--color-text)] mb-1.5">
              Deskripsi Lengkap
            </label>
            <textarea
              required
              minLength={10}
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Jelaskan ringkasan isi presentasi, target audiens, dan poin-poin utamanya..."
              className="w-full rounded-xl border border-[var(--color-border)] bg-[var(--color-background)] px-4 py-2.5 text-sm text-[var(--color-text)] focus:border-[var(--color-primary)] focus:outline-none"
            />
          </div>
        </div>

        {uploading && mode === 'upload' ? (
          <div className="space-y-2">
            <div className="flex justify-between text-xs font-medium text-[var(--color-text-muted)]">
              <span>Mengunggah &amp; memproses slide...</span>
              <span className="font-mono tabular-nums">{progress}%</span>
            </div>
            <div className="h-2 w-full rounded-full bg-[var(--color-surface-muted)] overflow-hidden">
              <div
                className="h-full bg-[var(--color-primary)] transition-all duration-200"
                style={{ width: `${progress}%` }}
              />
            </div>
          </div>
        ) : null}

        <div className="flex items-center justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={() => navigate('/galeri')}
            className="rounded-xl border border-[var(--color-border)] px-4 py-2.5 text-sm font-medium text-[var(--color-text)] hover:bg-[var(--color-surface-muted)] whitespace-nowrap"
          >
            Batal
          </button>
          <button
            type="submit"
            disabled={!canSubmit}
            className="inline-flex items-center gap-2 rounded-xl bg-[var(--color-primary)] px-6 py-2.5 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50 whitespace-nowrap"
          >
            {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <UploadCloud className="w-4 h-4" />}
            <span>
              {uploading
                ? 'Menyimpan...'
                : mode === 'google_slides'
                  ? 'Publikasikan Google Slides'
                  : 'Publikasikan Presentasi'}
            </span>
          </button>
        </div>
      </form>
    </div>
  );
}
