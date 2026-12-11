import { Component, type ErrorInfo, type ReactNode } from 'react';
import { TriangleAlert } from 'lucide-react';
import { Button, Card } from './ui';

/**
 * Error boundary per halaman (v1.8.0).
 *
 * Tanpa ini, satu error render di halaman mana pun (mis. field API
 * yang undefined) membuat seluruh aplikasi blank. Boundary ini
 * menangkap error render anaknya dan menampilkan pesan ramah Bahasa
 * Indonesia + dua jalan keluar: "Coba lagi" (reset boundary, render
 * ulang halaman yang sama) dan "Kembali ke Dashboard" (muat ulang
 * penuh ke "/", yang juga membersihkan state yang rusak).
 *
 * Aksesibilitas: panel berperan sebagai alert, fokus keyboard pindah
 * ke judul saat error tampil, tombol punya cincin fokus terlihat dan
 * target sentuh cukup besar di HP. Warna memakai token tema sehingga
 * bagus di mode terang maupun gelap. Detail teknis (pesan error)
 * disembunyikan di balik <details> — cukup untuk dilaporkan, tidak
 * mengintimidasi user.
 *
 * Cara pakai (wiring di router, dikerjakan terpisah):
 *
 *   // Bungkus element tiap route, resetKey = pathname supaya error
 *   // lama otomatis bersih saat user pindah halaman:
 *   function PageShell({ children }: { children: ReactNode }) {
 *     const location = useLocation();
 *     return (
 *       <PageErrorBoundary resetKey={location.pathname}>
 *         {children}
 *       </PageErrorBoundary>
 *     );
 *   }
 *   { path: 'collections/:id', element: <PageShell><Collections /></PageShell> }
 *
 * Alternatif tanpa resetKey: beri `key={location.pathname}` pada
 * boundary — remount saat route berubah juga membersihkan error.
 *
 * Tombol Dashboard memakai anchor biasa (href="/"), bukan <Link>,
 * supaya boundary tetap bekerja walau dipasang di luar konteks
 * Router.
 */
interface PageErrorBoundaryProps {
  children: ReactNode;
  /** Berubahnya nilai ini (mis. pathname) me-reset error yang tampil. */
  resetKey?: string;
  /** Dipanggil saat user menekan "Coba lagi" / boundary ter-reset. */
  onReset?: () => void;
}

interface PageErrorBoundaryState {
  error: Error | null;
}

const FOCUS_RING =
  'outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-[rgb(var(--color-background))]';

export class PageErrorBoundary extends Component<
  PageErrorBoundaryProps,
  PageErrorBoundaryState
> {
  state: PageErrorBoundaryState = { error: null };

  private headingRef: HTMLHeadingElement | null = null;

  static getDerivedStateFromError(error: Error): PageErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    // Tetap catat ke konsol supaya error aslinya bisa ditelusuri;
    // user hanya melihat pesan ramah di bawah.
    console.error('PageErrorBoundary menangkap error render:', error, info);
  }

  componentDidMount(): void {
    // Error bisa sudah tertangkap sejak render pertama (anak meledak
    // saat mount) — componentDidUpdate tidak jalan untuk itu.
    if (this.state.error !== null) {
      this.headingRef?.focus();
    }
  }

  componentDidUpdate(
    prevProps: PageErrorBoundaryProps,
    prevState: PageErrorBoundaryState,
  ): void {
    if (
      this.state.error !== null &&
      prevProps.resetKey !== this.props.resetKey
    ) {
      this.reset();
      return;
    }
    // Error baru saja tampil: pindahkan fokus ke judul supaya user
    // keyboard/screen-reader langsung tahu halaman bermasalah.
    if (prevState.error === null && this.state.error !== null) {
      this.headingRef?.focus();
    }
  }

  private reset = (): void => {
    this.setState({ error: null });
    this.props.onReset?.();
  };

  render(): ReactNode {
    if (this.state.error === null) {
      return this.props.children;
    }

    return (
      <div className="px-4 py-10 sm:py-16">
        <Card className="mx-auto max-w-lg py-10 text-center">
          <div role="alert">
            <TriangleAlert
              className="mx-auto h-10 w-10 text-[rgb(var(--color-text-muted))]"
              aria-hidden="true"
            />
            <h1
              ref={(node) => {
                this.headingRef = node;
              }}
              tabIndex={-1}
              className="mt-4 break-words text-xl font-semibold outline-none"
            >
              Halaman ini bermasalah
            </h1>
            <p className="mx-auto mt-2 max-w-md break-words text-sm leading-relaxed text-[rgb(var(--color-text-muted))]">
              Ada data yang tidak bisa ditampilkan di halaman ini. Datamu
              aman — coba muat lagi halamannya, atau kembali ke Dashboard.
            </p>
            <div className="mt-6 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center">
              <Button
                onClick={this.reset}
                className={`min-h-11 ${FOCUS_RING}`}
              >
                Coba lagi
              </Button>
              <a
                href="/"
                className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-[rgb(var(--color-border))] px-4 py-2 text-sm font-medium transition-colors hover:bg-muted ${FOCUS_RING}`}
              >
                Kembali ke Dashboard
              </a>
            </div>
            {this.state.error.message && (
              <details className="mx-auto mt-6 max-w-md text-left">
                <summary
                  className={`cursor-pointer rounded text-center text-xs text-[rgb(var(--color-text-muted))] ${FOCUS_RING}`}
                >
                  Detail teknis
                </summary>
                <p className="mt-2 break-words rounded bg-muted px-3 py-2 font-mono text-xs text-[rgb(var(--color-text-muted))]">
                  {this.state.error.message}
                </p>
              </details>
            )}
          </div>
        </Card>
      </div>
    );
  }
}

export default PageErrorBoundary;
