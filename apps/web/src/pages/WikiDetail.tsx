import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { BookOpen, Images, Layers, Pencil, Trash2 } from 'lucide-react';
import { deleteWikiPage, getWikiPage, linkedWorkTitle, useWorkOptions } from '../lib/knowledge';
import { getWikiGallery, type WikiGalleryWork } from '../lib/gallery';
import { resolveCoverSrc } from '../lib/covers';
import { formatLabel, formatMediaTypeLabel, formatWorkStatusLabel } from '../lib/labels';
import { SourceInfo, SpoilerBadge, SpoilerContent } from '../components/Spoiler';
import Markdown from '../components/Markdown';
import { CoverImage } from '../components/CoverImage';
import { GalleryGrid } from '../components/Gallery';
import { Badge, Button, Card, EmptyState, PageHeader, Spinner } from '../components/ui';
import BackButton from '../components/BackButton';
import { IS_PUBLIC_BUILD } from '../lib/appMode';

/** Baris infobox yang hanya tampil bila datanya memang ada. */
function infoboxRows(work: WikiGalleryWork): Array<[string, string]> {
  const rows: Array<[string, string]> = [
    ['Tipe', formatMediaTypeLabel(work.mediaType)],
    ['Status', formatWorkStatusLabel(work.status)],
  ];
  if (work.releaseYear) rows.push(['Tahun rilis', String(work.releaseYear)]);
  if (work.originalTitle) rows.push(['Judul asli', work.originalTitle]);
  if (work.author) rows.push(['Penulis', work.author]);
  if (work.artist) rows.push(['Artis', work.artist]);
  if (work.studio) rows.push(['Studio', work.studio]);
  if (work.publisher) rows.push(['Penerbit / Platform', work.publisher]);
  if (work.genres.length > 0) rows.push(['Genre', work.genres.map((genre) => formatLabel(genre)).join(', ')]);
  // Rating personal hanya mode privat (API pun mengosongkannya di
  // mode publik; ini penjaga kedua di sisi tampilan).
  if (!IS_PUBLIC_BUILD && work.rating !== null && work.rating !== undefined) {
    rows.push(['Rating personal', `${work.rating}/100`]);
  }
  if (work.totalVolume) rows.push(['Total volume', String(work.totalVolume)]);
  if (work.totalChapter) rows.push(['Total chapter', String(work.totalChapter)]);
  if (work.totalEpisode) rows.push(['Total episode', String(work.totalEpisode)]);
  if (work.totalSeason) rows.push(['Total season', String(work.totalSeason)]);
  if (work.totalPage) rows.push(['Total halaman', String(work.totalPage)]);
  return rows;
}

export default function WikiDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  // Mode Edit (v1.7.8): Hapus hanya muncul setelah klik Edit.
  const [editMode, setEditMode] = useState(false);

  const {
    data: wikiPage,
    isPending,
    isError,
    error,
  } = useQuery({
    queryKey: ['wiki', id],
    queryFn: () => getWikiPage(id ?? ''),
    enabled: Boolean(id),
  });

  const worksQuery = useWorkOptions();
  const works = worksQuery.data?.items ?? [];

  // Infobox + galeri karya (v1.8.0). Gagal memuat galeri tidak boleh
  // menjatuhkan halaman wiki — seksinya saja yang tidak tampil.
  const galleryQuery = useQuery({
    queryKey: ['wiki-gallery', id],
    queryFn: () => getWikiGallery(id ?? ''),
    enabled: Boolean(id) && Boolean(wikiPage?.workId),
  });
  const gallery = galleryQuery.data;
  const galleryWork = gallery?.work ?? null;

  const deleteMutation = useMutation({
    mutationFn: () => deleteWikiPage(id ?? ''),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['wiki'] });
      navigate('/wiki');
    },
  });

  if (isPending) {
    return (
      <div className="flex items-center justify-center py-16">
        <Spinner className="h-8 w-8" />
      </div>
    );
  }

  if (isError || !wikiPage) {
    return (
      <EmptyState
        icon={<BookOpen className="h-8 w-8" />}
        title="Halaman wiki tidak ditemukan"
        description={error instanceof Error ? error.message : undefined}
        action={
          <Link to="/wiki">
            <Button>Kembali ke Wiki</Button>
          </Link>
        }
      />
    );
  }

  const workTitle = linkedWorkTitle(wikiPage, works);

  return (
    <div>
      <PageHeader
        title={wikiPage.title}
        description={workTitle ? `Terkait: ${workTitle}` : undefined}
        actions={
          <>
            <BackButton fallbackTo="/wiki" />
            {!IS_PUBLIC_BUILD && (
              <>
                {!editMode ? (
                  <Button variant="ghost" onClick={() => setEditMode(true)}>
                    <Pencil className="h-4 w-4" /> Edit
                  </Button>
                ) : (
                  <>
                    <Link to={`/wiki/${wikiPage.id}/edit`}>
                      <Button variant="ghost">
                        <Pencil className="h-4 w-4" /> Edit data
                      </Button>
                    </Link>
                    <Button
                      variant="ghost"
                      onClick={() => {
                        setEditMode(false);
                        setConfirmingDelete(false);
                      }}
                    >
                      Selesai
                    </Button>
                  </>
                )}
                {editMode &&
                  (confirmingDelete ? (
                    <>
                      <Button
                        variant="danger"
                        disabled={deleteMutation.isPending}
                        onClick={() => deleteMutation.mutate()}
                      >
                        Ya, hapus
                      </Button>
                      <Button variant="ghost" onClick={() => setConfirmingDelete(false)}>
                        Batal
                      </Button>
                    </>
                  ) : (
                    <Button variant="danger" onClick={() => setConfirmingDelete(true)}>
                      <Trash2 className="h-4 w-4" /> Hapus
                    </Button>
                  ))}
              </>
            )}
          </>
        }
      />

      {!IS_PUBLIC_BUILD && deleteMutation.isError ? (
        <p className="mb-4 text-sm text-red-600">Gagal menghapus halaman wiki. Coba lagi.</p>
      ) : null}

      {workTitle && wikiPage.workId ? (
        <div className="mb-4">
          <Link to={`/library/${wikiPage.workId}`}>
            <Badge>{workTitle}</Badge>
          </Link>
        </div>
      ) : null}

      <div className="mb-4 flex flex-wrap gap-1.5">
        <SpoilerBadge level={wikiPage.spoilerLevel} />
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Card className="min-w-0">
          <SpoilerContent level={wikiPage.spoilerLevel}>
            <Markdown content={wikiPage.contentMarkdown} />
          </SpoilerContent>
          <SourceInfo source={wikiPage} />
        </Card>

        {wikiPage.workId ? (
          <aside aria-label="Infobox karya" className="min-w-0">
            <Card>
              {galleryQuery.isPending ? (
                <div aria-label="Memuat infobox karya" aria-busy="true" className="space-y-3">
                  <div className="mx-auto aspect-[2/3] w-40 animate-pulse rounded-lg bg-muted" />
                  <div className="h-4 w-2/3 animate-pulse rounded bg-muted" />
                  <div className="h-3 w-full animate-pulse rounded bg-muted" />
                  <div className="h-3 w-5/6 animate-pulse rounded bg-muted" />
                </div>
              ) : galleryWork ? (
                <>
                  <CoverImage
                    src={resolveCoverSrc(galleryWork.coverPath)}
                    alt={`Cover ${galleryWork.title}`}
                    title={galleryWork.title}
                    className="mx-auto aspect-[2/3] w-40 rounded-lg border border-[rgb(var(--color-border))] object-cover"
                    placeholderClassName="mx-auto flex aspect-[2/3] w-40 items-center justify-center rounded-lg border border-[rgb(var(--color-border))] bg-muted text-3xl font-semibold text-[rgb(var(--color-text-muted))]"
                  />
                  <h2 className="mt-3 text-center text-base font-semibold">
                    <Link
                      to={`/library/${galleryWork.id}`}
                      className="hover:underline focus:outline-none focus:ring-2 focus:ring-accent"
                    >
                      {galleryWork.title}
                    </Link>
                  </h2>
                  <dl className="mt-3 divide-y divide-[rgb(var(--color-border))] text-sm">
                    {infoboxRows(galleryWork).map(([label, value]) => (
                      <div key={label} className="flex gap-3 py-2">
                        <dt className="w-32 shrink-0 text-[rgb(var(--color-text-muted))]">
                          {label}
                        </dt>
                        <dd className="min-w-0 break-words font-medium">{value}</dd>
                      </div>
                    ))}
                  </dl>
                </>
              ) : (
                <p className="text-sm text-[rgb(var(--color-text-muted))]">
                  Detail karya belum bisa dimuat.
                </p>
              )}
            </Card>
          </aside>
        ) : null}
      </div>

      {wikiPage.workId && gallery && gallery.items.length > 0 ? (
        <Card className="mt-4">
          <h2 className="mb-3 flex items-center gap-2 text-base font-semibold">
            <Images className="h-4 w-4" /> Galeri ({gallery.items.length})
          </h2>
          <GalleryGrid images={gallery.items} />
        </Card>
      ) : null}

      {wikiPage.workId && gallery && galleryWork ? (
        gallery.volumeItems.length > 0 ||
        galleryWork.totalVolume ||
        galleryWork.totalChapter ||
        galleryWork.totalEpisode ? (
          <Card className="mt-4">
            <h2 className="mb-3 flex items-center gap-2 text-base font-semibold">
              <Layers className="h-4 w-4" /> Volume
            </h2>
            <p className="mb-3 text-sm text-[rgb(var(--color-text-muted))]">
              {[
                galleryWork.totalVolume ? `${galleryWork.totalVolume} volume` : null,
                galleryWork.totalChapter ? `${galleryWork.totalChapter} chapter` : null,
                galleryWork.totalEpisode ? `${galleryWork.totalEpisode} episode` : null,
                galleryWork.totalSeason ? `${galleryWork.totalSeason} season` : null,
                galleryWork.totalPage ? `${galleryWork.totalPage} halaman` : null,
              ]
                .filter(Boolean)
                .join(' · ') || 'Total volume belum tercatat.'}
            </p>
            {gallery.volumeItems.length > 0 ? (
              <GalleryGrid images={gallery.volumeItems} />
            ) : (
              <p className="text-sm text-[rgb(var(--color-text-muted))]">
                Belum ada gambar cover volume yang tersimpan.
              </p>
            )}
          </Card>
        ) : editMode && !IS_PUBLIC_BUILD ? (
          <Card className="mt-4">
            <h2 className="mb-2 flex items-center gap-2 text-base font-semibold">
              <Layers className="h-4 w-4" /> Volume
            </h2>
            <p className="text-sm text-[rgb(var(--color-text-muted))]">
              Data volume karya ini belum tercatat. Isi total volume/chapter/episode di data karya,
              atau unggah lampiran gambar bernama volume (mis. volume-1.jpg) di halaman karya —
              bagian ini tampil otomatis setelah datanya ada.
            </p>
          </Card>
        ) : null
      ) : null}
    </div>
  );
}
