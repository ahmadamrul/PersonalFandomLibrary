import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Users } from 'lucide-react';
import type { CharacterRole } from '@pfl/shared';
import { normalizeCharacterRole, type WikiPage } from '../lib/knowledge';
import { listWorkCharacters, type Work, type WorkCharacter } from '../lib/works';
import Markdown from './Markdown';
import { SourceInfo, SpoilerBadge, SpoilerContent } from './Spoiler';
import { Badge, Button, Card, EmptyState, Spinner } from './ui';
import { IS_PUBLIC_BUILD } from '../lib/appMode';
import { createWikiDraftFromData } from '../lib/wiki-draft';
import { resolveCharacterImage, resolveCoverSrc } from '../lib/covers';
import { WORK_DETAIL_CONTENT_GRID_CLASS } from '../lib/workDetailLayout';
import { CoverImage } from './CoverImage';
import { formatLabel, formatMediaTypeLabel, formatWorkStatusLabel } from '../lib/labels';

/**
 * Tab "Wiki" di WorkDetail — wiki per karya ala Fandom: infobox,
 * sinopsis, halaman wiki karya (bila ada), dan grid karakter
 * dikelompokkan Main / Supporting / NPC dari role appearance.
 * Semua data dari API; tidak ada daftar karakter hardcode.
 * Untuk drama, gridnya dilabeli Cast (Pemeran Utama / Pendukung).
 */

export const ROLE_ORDER: CharacterRole[] = ['main', 'supporting', 'npc'];

/** Label grup role; drama memakai istilah cast. */
export function roleGroupLabel(role: CharacterRole, isDrama: boolean): string {
  if (isDrama) {
    if (role === 'main') return 'Pemeran Utama';
    if (role === 'supporting') return 'Pemeran Pendukung';
    return 'NPC';
  }
  if (role === 'main') return 'Karakter Utama';
  if (role === 'supporting') return 'Karakter Pendukung';
  return 'NPC';
}

/** Kelompokkan karakter per role, urut main → supporting → npc. */
export function groupCharactersByRole(
  characters: WorkCharacter[],
): Array<{ role: CharacterRole; items: WorkCharacter[] }> {
  const groups = new Map<CharacterRole, WorkCharacter[]>();
  for (const role of ROLE_ORDER) groups.set(role, []);
  for (const character of characters) {
    const role = normalizeCharacterRole(character.role);
    groups.get(role)?.push(character);
  }
  return ROLE_ORDER.map((role) => ({
    role,
    items: groups.get(role) ?? [],
  })).filter((group) => group.items.length > 0);
}

function characterInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return words
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase() ?? '')
    .join('');
}

/**
 * Foto kartu karakter tab Wiki: still pertama galeri bila ada,
 * fallback ke headshot aktor (portraitPath), terakhir null —
 * pemanggil menampilkan inisial bila null. Logikanya tinggal di
 * lib/covers (resolveCharacterImage) supaya sama persis dengan
 * foto utama halaman detail.
 */
export function resolveCharacterCardImage(character: WorkCharacter): string | null {
  return resolveCharacterImage(character);
}

function CharacterCard({ character }: { character: WorkCharacter }) {
  // v1.7.3: portraitPath tersimpan relatif ("portraits/<file>") — harus
  // lewat resolvePortraitSrc supaya tampil. Stills galeri memakai
  // pola path yang sama, jadi resolve yang sama berlaku untuk keduanya.
  const portraitSrc = resolveCharacterCardImage(character);
  return (
    <Link
      to={`/characters/${character.characterId}`}
      className="group flex items-center gap-3 rounded-lg border border-[rgb(var(--color-border))] p-3 transition-colors hover:border-[rgb(var(--color-accent))] hover:bg-[rgb(var(--color-surface-muted))]"
    >
      {portraitSrc ? (
        <img
          src={portraitSrc}
          alt={character.name}
          loading="lazy"
          decoding="async"
          className="aspect-[3/4] w-14 shrink-0 rounded-xl border border-[rgb(var(--color-border))] object-cover object-top"
        />
      ) : (
        <span className="flex aspect-[3/4] w-14 shrink-0 items-center justify-center rounded-xl border border-[rgb(var(--color-border))] bg-muted text-base font-bold text-[rgb(var(--color-text-muted))]">
          {characterInitials(character.name)}
        </span>
      )}
      <span className="min-w-0">
        <span className="block truncate text-sm font-medium group-hover:underline">
          {character.name}
        </span>
        <span className="mt-0.5 block text-xs text-[rgb(var(--color-text-muted))]">
          {character.role === 'main' ? 'Utama' : character.role === 'npc' ? 'NPC' : 'Pendukung'}
          {character.firstAppearance ? ` · ${character.firstAppearance}` : ''}
        </span>
      </span>
    </Link>
  );
}

export default function WorkWikiTab({
  work,
  wikiPage,
}: {
  work: Work;
  wikiPage?: WikiPage | null;
}) {
  const isDrama = work.mediaType === 'drama';
  // v1.8.6: tidak ada lagi tombol Edit di bawah Sinopsis — tombol itu
  // membingungkan (sinopsis diedit lewat "Edit data" di header
  // WorkDetail) dan menyembunyikan satu-satunya jalan membuat draf
  // wiki. Aksi wiki tampil langsung; mode publik tetap tidak ada.
  const [draftNotice, setDraftNotice] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const draftMutation = useMutation({
    mutationFn: () => createWikiDraftFromData(work),
    onSuccess: (page) => {
      setDraftNotice(`Draf wiki dibuat: ${page.title}. Buka halaman Wiki untuk mengeditnya.`);
      void queryClient.invalidateQueries({ queryKey: ['wiki', 'work', work.id] });
      void queryClient.invalidateQueries({ queryKey: ['wiki'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (err) => {
      setDraftNotice(
        err instanceof Error ? `Gagal membuat draf: ${err.message}` : 'Gagal membuat draf wiki.',
      );
    },
  });
  const charactersQuery = useQuery({
    queryKey: ['work-characters', work.id],
    queryFn: () => listWorkCharacters(work.id),
    retry: false,
  });
  const characters = charactersQuery.data ?? [];
  const groups = groupCharactersByRole(characters);

  const infobox: Array<[string, string]> = [
    ['Tipe', formatMediaTypeLabel(work.mediaType)],
    ['Status', formatWorkStatusLabel(work.status)],
    ['Tahun', work.releaseYear ? String(work.releaseYear) : '—'],
    ['Penulis', work.author || '—'],
    ['Ilustrator', work.artist || '—'],
    ['Studio', work.studio || '—'],
    ['Penerbit', work.publisher || '—'],
    ['Rating', work.rating !== undefined && work.rating !== null ? `${work.rating}/100` : '—'],
  ];

  return (
    <div className={WORK_DETAIL_CONTENT_GRID_CLASS}>
      {/* Infobox ala Fandom: cover + data singkat karya. */}
      <aside>
        <Card className="overflow-hidden p-0">
          <CoverImage
            src={resolveCoverSrc(work.coverPath)}
            alt={`Cover ${work.title}`}
            title={work.title}
            className="aspect-[3/4] w-full object-cover"
            placeholderClassName="flex aspect-[3/4] w-full items-center justify-center bg-muted text-5xl font-bold text-[rgb(var(--color-text-muted))]"
          />
          <div className="p-4">
            <h2 className="break-words text-base font-semibold">{work.title}</h2>
            {work.originalTitle ? (
              <p className="mt-0.5 text-xs text-[rgb(var(--color-text-muted))]">
                {work.originalTitle}
              </p>
            ) : null}
            <dl className="mt-4 space-y-2">
              {infobox.map(([label, value]) => (
                <div
                  key={label}
                  className="flex items-start justify-between gap-3 border-b border-[rgb(var(--color-border))] pb-2 text-sm last:border-0 last:pb-0"
                >
                  <dt className="shrink-0 text-[rgb(var(--color-text-muted))]">{label}</dt>
                  <dd className="min-w-0 break-words text-right font-medium">{value}</dd>
                </div>
              ))}
            </dl>
            {work.genres && work.genres.length > 0 ? (
              <div className="mt-4">
                <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-[rgb(var(--color-text-muted))]">
                  Genre
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {work.genres.map((genre) => (
                    <Badge key={genre}>{formatLabel(genre)}</Badge>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        </Card>
      </aside>

      <div className="min-w-0 space-y-6">
        {/* Sinopsis */}
        <section>
          <h2 className="mb-2 text-lg font-semibold">Sinopsis</h2>
          {work.description ? (
            <p className="whitespace-pre-line break-words leading-relaxed">{work.description}</p>
          ) : (
            <p className="text-sm text-[rgb(var(--color-text-muted))]">
              Belum ada sinopsis untuk karya ini.
            </p>
          )}
        </section>

        {/* Aksi wiki (v1.8.6): langsung tampil, tanpa tombol Edit
            perantara — draf wiki dari data adalah satu-satunya jalan
            membuat halaman wiki karya dari sini. */}
        {!IS_PUBLIC_BUILD && (
          <div className="flex flex-wrap items-center gap-2">
            {!wikiPage && (
              <Button
                variant="ghost"
                disabled={draftMutation.isPending}
                onClick={() => draftMutation.mutate()}
              >
                {draftMutation.isPending ? 'Menyusun draf…' : 'Buat draf wiki dari data'}
              </Button>
            )}
            {wikiPage && (
              <Link to={`/wiki/${wikiPage.id}`}>
                <Button variant="ghost">Edit halaman wiki</Button>
              </Link>
            )}
          </div>
        )}
        {draftNotice && <p className="text-sm">{draftNotice}</p>}

        {/* Halaman wiki karya, bila ada — spoiler major/full collapsed. */}
        {wikiPage ? (
          <section>
            <div className="mb-2 flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-semibold">Wiki</h2>
              <SpoilerBadge level={wikiPage.spoilerLevel} />
              <Link
                to={`/wiki/${wikiPage.id}`}
                className="text-sm font-medium text-accent hover:underline"
              >
                {wikiPage.title} →
              </Link>
            </div>
            <SpoilerContent level={wikiPage.spoilerLevel}>
              <Markdown content={wikiPage.contentMarkdown} />
              <SourceInfo source={wikiPage} />
            </SpoilerContent>
          </section>
        ) : null}

        {/* Grid karakter / cast, dikelompokkan per role. */}
        <section>
          <h2 className="mb-3 text-lg font-semibold">{isDrama ? 'Pemeran' : 'Karakter'}</h2>
          {charactersQuery.isPending ? (
            <div className="flex items-center py-4">
              <Spinner className="h-6 w-6" />
            </div>
          ) : charactersQuery.isError ? (
            <p className="text-sm text-red-600">Gagal memuat karakter.</p>
          ) : characters.length === 0 ? (
            <EmptyState
              icon={<Users className="h-8 w-8" />}
              title="Belum ada karakter"
              description="Karya ini belum punya karakter yang tercatat."
            />
          ) : (
            <div className="space-y-5">
              {groups.map((group) => (
                <div key={group.role}>
                  <h3 className="mb-2 text-sm font-semibold">
                    {roleGroupLabel(group.role, isDrama)} ({group.items.length})
                  </h3>
                  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                    {group.items.map((character) => (
                      <CharacterCard key={character.id} character={character} />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
