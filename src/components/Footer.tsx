import { useApp } from '../context/AppContext';

export function Footer() {
  const { settings, menus, navigate } = useApp();

  return (
    <footer className="mt-20 border-t border-[var(--color-border)] bg-[var(--color-surface)]">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-12">
        <div className="grid grid-cols-1 gap-8 md:grid-cols-3">
          <div className="space-y-2">
            <p className="font-display text-lg font-bold text-[var(--color-text)]">
              {settings?.site_name || 'Galeri PPT'}
            </p>
            <p className="text-sm text-[var(--color-text-muted)] leading-relaxed max-w-sm">
              {settings?.site_description ||
                'Platform kurasi dan berbagi slide presentasi profesional.'}
            </p>
          </div>

          <div>
            <p className="text-sm font-semibold text-[var(--color-text)] mb-3">Navigasi</p>
            <ul className="grid grid-cols-2 gap-2 text-sm text-[var(--color-text-muted)]">
              {menus.slice(0, 6).map((m) => (
                <li key={m.id}>
                  <button
                    type="button"
                    onClick={() =>
                      m.is_external === 1 ? window.location.assign(m.href) : navigate(m.href)
                    }
                    className="hover:text-[var(--color-text)] transition-colors text-left"
                  >
                    {m.label}
                  </button>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <p className="text-sm font-semibold text-[var(--color-text)] mb-3">Ketentuan Unggah</p>
            <ul className="space-y-2 text-sm text-[var(--color-text-muted)]">
              <li>
                <span>
                  Batas ukuran: {settings?.max_upload_mb ?? 25} MB ({settings?.allowed_formats ?? '.ppt,.pptx'})
                </span>
              </li>
              <li>
                <span>Mendukung tautan pratinjau Google Slides</span>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-10 pt-6 border-t border-[var(--color-border)] flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[var(--color-text-muted)]">
          <p>
            &copy; {new Date().getFullYear()} {settings?.site_name || 'Galeri PPT'}. Seluruh hak cipta dilindungi.
          </p>
          <p>Dibangun untuk eksplorasi dan berbagi materi presentasi.</p>
        </div>
      </div>
    </footer>
  );
}
