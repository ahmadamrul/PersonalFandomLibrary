import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Bot, MessageCircle } from 'lucide-react';
import { getPelyProvider, listConversations } from '../lib/pely';
import { Button, Card, Spinner } from './ui';

/**
 * Tab PELY di Pengaturan (v1.8.0) — pengaturan/status asisten,
 * BUKAN chat-nya (chat tetap di sidebar/panel floating). Yang ada
 * di API: provider (selalu 'local', asisten lokal tanpa API AI
 * luar) + riwayat percakapan. Audit aksi PELY (pely_action_logs)
 * tidak punya endpoint baca, jadi tidak ditampilkan — jujur,
 * bukan tombol mati.
 */
export default function PelySettingsPanel() {
  const providerQuery = useQuery({
    queryKey: ['pely-provider'],
    queryFn: getPelyProvider,
    retry: false,
  });
  const conversationsQuery = useQuery({
    queryKey: ['pely-conversations'],
    queryFn: listConversations,
    retry: false,
  });

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card>
        <h2 className="mb-4 flex items-center gap-2 text-base font-semibold">
          <Bot className="h-4 w-4" aria-hidden="true" /> Asisten PELY
        </h2>
        {providerQuery.isPending ? (
          <div className="flex items-center gap-2 py-2 text-sm">
            <Spinner className="h-5 w-5" /> Memuat status PELY…
          </div>
        ) : providerQuery.isError ? (
          <p className="text-sm text-red-600" role="alert">
            Status PELY gagal dimuat.
          </p>
        ) : (
          <dl className="grid gap-2 text-sm">
            <div className="flex justify-between gap-2">
              <dt className="text-[rgb(var(--color-text-muted))]">Provider</dt>
              <dd className="font-medium">
                {providerQuery.data.provider === 'local'
                  ? 'Lokal (tanpa API AI luar)'
                  : providerQuery.data.provider}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-[rgb(var(--color-text-muted))]">Status</dt>
              <dd className="font-medium">
                {providerQuery.data.available ? 'Aktif' : 'Tidak tersedia'}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-[rgb(var(--color-text-muted))]">Percakapan tersimpan</dt>
              <dd className="font-medium tabular-nums">
                {conversationsQuery.data ? conversationsQuery.data.length : '—'}
              </dd>
            </div>
          </dl>
        )}
        <p className="mt-4 text-sm text-[rgb(var(--color-text-muted))]">
          PELY menjawab dari data library kamu sendiri. Perubahan data yang dia usulkan selalu
          menunggu konfirmasi kamu dulu, dan menghapus data tidak bisa lewat PELY.
        </p>
        <Link to="/pely" className="mt-4 inline-block">
          <Button>
            <MessageCircle className="h-4 w-4" aria-hidden="true" /> Buka Chat PELY
          </Button>
        </Link>
      </Card>
    </div>
  );
}
