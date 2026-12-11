import { useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Database,
  Download,
  Eye,
  LogOut,
  Settings as SettingsIcon,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { APP_MODE } from '../lib/appMode';
import { getHealth } from '../lib/api';
import {
  applyTheme,
  backupDatabase,
  DEFAULT_PREFERENCES,
  exportData,
  getDataCounts,
  importData,
  loadPreferences,
  savePreferences,
  saveServerTheme,
  type AppPreferences,
  type ImportSummary,
} from '../lib/settings';
import { Button, Card, EmptyState, PageHeader, Spinner } from '../components/ui';
import { cn } from '../lib/utils';
import Updates from './Updates';
import SyncArsip from './SyncArsip';
import Import from './Import';
import Activity from './Activity';
import Log from './Log';
import Health from './Health';
import PelySettingsPanel from '../components/PelySettingsPanel';
import { getAuthStatus, logout } from '../lib/auth';

/**
 * Pengaturan = hub admin bertab (v1.8.0). Semua urusan sistem
 * pindah ke sini dari sidebar: Pembaruan, Sync Arsip, Impor,
 * Aktivitas, Log, Kesehatan Data, dan status PELY — masing-masing
 * komponen halaman asalnya dirender embedded (tanpa duplikasi
 * logika). Route lama (/updates, /sync-arsip, /import, /activity,
 * /log, /health) redirect ke tab yang sesuai. Tab aktif di URL
 * (?tab=) supaya bisa di-bookmark; query lain (mis. ?work= dari
 * tombol Pantau) dipertahankan. Chat PELY tetap di sidebar/panel.
 */
type SettingsTab =
  | 'umum'
  | 'data'
  | 'pembaruan'
  | 'sync-arsip'
  | 'impor'
  | 'aktivitas'
  | 'log'
  | 'kesehatan'
  | 'pely';

const SETTINGS_TABS: Array<{ id: SettingsTab; label: string }> = [
  { id: 'umum', label: 'Umum' },
  { id: 'data', label: 'Data & Backup' },
  { id: 'pembaruan', label: 'Pembaruan' },
  { id: 'sync-arsip', label: 'Sync Arsip' },
  { id: 'impor', label: 'Impor' },
  { id: 'aktivitas', label: 'Aktivitas' },
  { id: 'log', label: 'Log' },
  { id: 'kesehatan', label: 'Kesehatan Data' },
  { id: 'pely', label: 'PELY' },
];

function parseSettingsTab(value: string | null): SettingsTab {
  return SETTINGS_TABS.some((entry) => entry.id === value) ? (value as SettingsTab) : 'umum';
}

/** Tab yang isinya komponen halaman sistem (embedded). */
function renderSystemTab(tab: SettingsTab) {
  switch (tab) {
    case 'pembaruan':
      return <Updates embedded />;
    case 'sync-arsip':
      return <SyncArsip embedded />;
    case 'impor':
      return <Import embedded />;
    case 'aktivitas':
      return <Activity embedded />;
    case 'log':
      return <Log embedded />;
    case 'kesehatan':
      return <Health embedded />;
    case 'pely':
      return <PelySettingsPanel />;
    default:
      return null;
  }
}

export default function Settings() {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const tab = parseSettingsTab(searchParams.get('tab'));
  const selectTab = (next: SettingsTab) => {
    const params = new URLSearchParams(searchParams);
    if (next === 'umum') {
      params.delete('tab');
    } else {
      params.set('tab', next);
    }
    setSearchParams(params, { replace: true });
  };
  const [prefs, setPrefs] = useState<AppPreferences>(() => loadPreferences());
  const [importSummary, setImportSummary] = useState<ImportSummary | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [backupError, setBackupError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'export' | 'import' | 'backup' | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);

  const countsQuery = useQuery({
    queryKey: ['dashboard'],
    queryFn: getDataCounts,
  });
  const healthQuery = useQuery({
    queryKey: ['health'],
    queryFn: getHealth,
  });
  const authQuery = useQuery({
    queryKey: ['auth-status'],
    queryFn: getAuthStatus,
    retry: false,
  });

  const updatePrefs = (next: AppPreferences) => {
    setPrefs(next);
    savePreferences(next);
  };

  const handleThemeChange = (theme: 'dark' | 'light') => {
    updatePrefs({ ...prefs, theme });
    // applyTheme sudah dipanggil savePreferences; pastikan langsung terasa.
    applyTheme(theme);
    // Sinkron ke server (fire-and-forget, gagal = diam saja). Ini
    // satu-satunya tempat Settings menyimpan tema ke server — Layout
    // hanya menerima event THEME_CHANGE_EVENT dan menggeser state-nya,
    // jadi tidak ada dobel-save.
    void saveServerTheme(theme);
  };

  const handleExport = async () => {
    setBusy('export');
    setExportError(null);
    try {
      await exportData();
    } catch (error) {
      setExportError(error instanceof Error ? error.message : 'Export gagal.');
    } finally {
      setBusy(null);
    }
  };

  const handleBackup = async () => {
    setBusy('backup');
    setBackupError(null);
    try {
      await backupDatabase();
    } catch (error) {
      setBackupError(error instanceof Error ? error.message : 'Backup gagal.');
    } finally {
      setBusy(null);
    }
  };

  const handleImportFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setBusy('import');
    setImportError(null);
    setImportSummary(null);
    try {
      const summary = await importData(file);
      setImportSummary(summary);
    } catch (error) {
      setImportError(error instanceof Error ? error.message : 'Import gagal.');
    } finally {
      setBusy(null);
    }
  };

  const counts = countsQuery.data;

  return (
    <div>
      <PageHeader
        title="Pengaturan"
        description="Preferensi, data & backup, pembaruan, sinkronisasi, impor, log, dan status sistem."
      />

      <div
        role="tablist"
        aria-label="Tab pengaturan"
        className="mb-6 flex gap-1 overflow-x-auto border-b border-[rgb(var(--color-border))]"
      >
        {SETTINGS_TABS.map((entry) => (
          <button
            key={entry.id}
            type="button"
            role="tab"
            id={`settings-tab-${entry.id}`}
            aria-selected={tab === entry.id}
            aria-controls={`settings-panel-${entry.id}`}
            onClick={() => selectTab(entry.id)}
            className={cn(
              'min-h-11 shrink-0 whitespace-nowrap rounded-t-md px-4 py-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent',
              tab === entry.id
                ? 'border-b-2 border-accent text-current'
                : 'text-[rgb(var(--color-text-muted))] hover:bg-muted hover:text-current',
            )}
          >
            {entry.label}
          </button>
        ))}
      </div>

      {tab !== 'umum' && tab !== 'data' ? (
        <div role="tabpanel" id={`settings-panel-${tab}`} aria-labelledby={`settings-tab-${tab}`}>
          {renderSystemTab(tab)}
        </div>
      ) : (
        <div
          role="tabpanel"
          id={`settings-panel-${tab}`}
          aria-labelledby={`settings-tab-${tab}`}
          className="grid gap-6 lg:grid-cols-2"
        >
          {/* Preferensi (tab Umum) */}
          {tab === 'umum' && (
            <Card>
              <h2 className="mb-4 flex items-center gap-2 text-base font-semibold">
                <SettingsIcon className="h-4 w-4" /> Preferensi
              </h2>

              <label className="mb-4 flex flex-col gap-1 text-sm">
                <span className="font-medium">Tema</span>
                <select
                  aria-label="Tema"
                  value={prefs.theme}
                  onChange={(event) => handleThemeChange(event.target.value as 'dark' | 'light')}
                  className="rounded-md border border-[rgb(var(--color-border))] bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent"
                >
                  <option value="dark">Gelap</option>
                  <option value="light">Terang</option>
                </select>
              </label>

              <label className="mb-4 flex flex-col gap-1 text-sm">
                <span className="font-medium">Item per halaman (default)</span>
                <select
                  aria-label="Item per halaman"
                  value={prefs.pageSize}
                  onChange={(event) =>
                    updatePrefs({ ...prefs, pageSize: Number(event.target.value) })
                  }
                  className="rounded-md border border-[rgb(var(--color-border))] bg-surface px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-accent"
                >
                  <option value={12}>12</option>
                  <option value={20}>20</option>
                  <option value={50}>50</option>
                </select>
              </label>

              <label className="flex cursor-pointer items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={prefs.showSpoilers}
                  onChange={(event) =>
                    updatePrefs({ ...prefs, showSpoilers: event.target.checked })
                  }
                  className="h-4 w-4 accent-indigo-600"
                />
                <span className="font-medium">Tampilkan konten spoiler</span>
              </label>

              <Button
                variant="ghost"
                className="mt-6"
                onClick={() => {
                  const defaults = { ...DEFAULT_PREFERENCES };
                  setPrefs(defaults);
                  savePreferences(defaults);
                  // Reset juga mengubah tema -> sinkronkan ke server.
                  void saveServerTheme(defaults.theme);
                }}
              >
                Kembalikan ke Default
              </Button>
              <p className="mt-2 text-xs text-[rgb(var(--color-text-muted))]">
                Preferensi tersimpan otomatis di localStorage browser ini.
              </p>
            </Card>
          )}

          {/* Data & Backup (tab Data) */}
          {tab === 'data' && (
            <Card>
              <h2 className="mb-4 flex items-center gap-2 text-base font-semibold">
                <Database className="h-4 w-4" /> Data &amp; Backup
              </h2>

              {countsQuery.isPending ? (
                <div className="flex items-center justify-center py-6">
                  <Spinner className="h-6 w-6" />
                </div>
              ) : countsQuery.isError || !counts ? (
                <EmptyState
                  title="Gagal memuat jumlah data"
                  description="Statistik dashboard tidak bisa dimuat."
                />
              ) : (
                <dl className="mb-4 grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-3">
                  {(
                    [
                      ['Karya', counts.works],
                      ['Karakter', counts.characters],
                      ['Universe', counts.universes],
                      ['Event', counts.events],
                      ['Catatan', counts.notes],
                      ['Teori', counts.theories],
                      ['Diskusi', counts.discussions],
                    ] as const
                  ).map(([label, value]) => (
                    <div key={label} className="flex justify-between gap-2">
                      <dt className="text-[rgb(var(--color-text-muted))]">{label}</dt>
                      <dd className="font-medium">{value}</dd>
                    </div>
                  ))}
                </dl>
              )}

              <p className="mb-4 text-xs text-[rgb(var(--color-text-muted))]">
                Versi aplikasi:{' '}
                {healthQuery.data ? (
                  <>
                    <span className="font-medium text-current">
                      {healthQuery.data.version ? `v${healthQuery.data.version}` : '—'}
                    </span>
                    {' · '}
                    <span>{healthQuery.data.status}</span>
                  </>
                ) : (
                  '—'
                )}
              </p>

              <div className="flex flex-wrap gap-2">
                <Button onClick={handleExport} disabled={busy !== null}>
                  <Download className="h-4 w-4" />
                  {busy === 'export' ? 'Mengekspor…' : 'Export JSON'}
                </Button>
                <Button
                  variant="ghost"
                  onClick={() => importInputRef.current?.click()}
                  disabled={busy !== null}
                >
                  <Upload className="h-4 w-4" />
                  {busy === 'import' ? 'Mengimpor…' : 'Import JSON'}
                </Button>
                <Button variant="ghost" onClick={handleBackup} disabled={busy !== null}>
                  <Database className="h-4 w-4" />
                  {busy === 'backup' ? 'Membackup…' : 'Backup Database'}
                </Button>
              </div>

              <input
                ref={importInputRef}
                type="file"
                accept="application/json,.json"
                className="hidden"
                aria-label="Pilih file JSON untuk import"
                onChange={handleImportFile}
              />

              {exportError && (
                <p className="mt-3 text-sm text-red-600" role="alert">
                  {exportError}
                </p>
              )}
              {backupError && (
                <p className="mt-3 text-sm text-red-600" role="alert">
                  {backupError}
                </p>
              )}
              {importError && (
                <p className="mt-3 text-sm text-red-600" role="alert">
                  {importError}
                </p>
              )}
              {importSummary && (
                <p
                  className="mt-3 rounded-md bg-emerald-100 px-3 py-2 text-sm text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300"
                  role="status"
                >
                  Import selesai: {importSummary.imported} diimpor
                  {importSummary.skipped > 0 ? `, ${importSummary.skipped} dilewati` : ''}.
                  {importSummary.message ? ` ${importSummary.message}` : ''}
                </p>
              )}
              <p className="mt-3 text-xs text-[rgb(var(--color-text-muted))]">
                Export mengunduh seluruh data sebagai JSON. Backup mengunduh file database (.db) apa
                adanya — simpan di tempat aman.
              </p>
            </Card>
          )}

          {/* Keamanan (tab Umum) */}
          {tab === 'umum' && (
            <Card>
              <h2 className="mb-4 flex items-center gap-2 text-base font-semibold">
                <ShieldCheck className="h-4 w-4" aria-hidden="true" /> Keamanan
              </h2>
              {authQuery.isPending ? (
                <p className="text-sm text-[rgb(var(--color-text-muted))]">
                  Memeriksa status login…
                </p>
              ) : authQuery.isError || !authQuery.data ? (
                <p className="text-sm text-red-600" role="alert">
                  Status login gagal dimuat.
                </p>
              ) : authQuery.data.passwordEnabled ? (
                <>
                  <p className="mb-4 text-sm text-[rgb(var(--color-text-muted))]">
                    Password privat <span className="font-medium text-current">aktif</span> —
                    aplikasi ini terkunci untuk yang tidak login.
                  </p>
                  <Button
                    variant="ghost"
                    onClick={() => {
                      void logout().then(() => navigate('/login'));
                    }}
                  >
                    <LogOut className="h-4 w-4" aria-hidden="true" /> Keluar
                  </Button>
                </>
              ) : (
                <p className="text-sm text-[rgb(var(--color-text-muted))]">
                  Password privat <span className="font-medium text-current">tidak aktif</span> —
                  aplikasi terbuka tanpa login. Aktifkan lewat konfigurasi server (hash password di
                  environment homelab) bila ingin mengunci akses.
                </p>
              )}
            </Card>
          )}

          {/* Varian Build (tab Umum) */}
          {tab === 'umum' && (
            <Card>
              <h2 className="mb-4 flex items-center gap-2 text-base font-semibold">
                <Eye className="h-4 w-4" /> Varian Build
              </h2>

              <p className="mb-3 text-sm text-[rgb(var(--color-text-muted))]">
                Build ini adalah varian{' '}
                <span className="font-medium text-current">
                  {APP_MODE === 'public' ? 'Publik' : 'Private'}
                </span>{' '}
                — aplikasi lengkap (tracker, catatan, teori, diskusi, PELY, dan pengaturan). Varian
                Publik adalah build terpisah dari codebase yang sama (
                <code>VITE_APP_MODE=public</code>) dan hanya berisi halaman wiki read-only; tidak
                ada cara berpindah varian dari dalam aplikasi — lihat docs/BUILD_MODES.md.
              </p>

              <p className="text-sm text-[rgb(var(--color-text-muted))]">
                Halaman ini sendiri hanya ada di varian Private.
              </p>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
