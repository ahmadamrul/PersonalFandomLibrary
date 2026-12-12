import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { db } from './index.js';
import { migrate } from './migrate.js';
import {
  characterAppearances,
  characterRelationships,
  characters,
  collectionItems,
  collections,
  discussions,
  eventParticipants,
  events,
  externalReferences,
  genres,
  locations,
  notes,
  organizations,
  readingProgress,
  tags,
  theories,
  universes,
  wikiPages,
  workGenres,
  workTags,
  works,
} from './schema.js';

// ---------------------------------------------------------------------------
// Personal Fandom Library — seed from the legacy static site export
// (apps/api/src/db/seed-data.json). No invented data: every row comes from
// that file, and the mapping rules below are the whole transformation.
// ---------------------------------------------------------------------------
// Mapping rules:
// - `slug` from the JSON is used as the row `id` (all ids are TEXT).
// - JSON-valued columns (altTitles, altNames, abilities, affiliations,
//   tags) use mode: 'json' in the schema, so Drizzle serializes them;
//   pass the arrays directly, never JSON.stringify (that would
//   double-encode).
// - created_at / updated_at are Date.now() at seed time (one shared value).
// - works.rating in the JSON is on a 0-10 scale; the schema stores 0-100,
//   so it is multiplied by 10 and rounded. null stays null.
// - events.importance in the JSON is 'low' | 'medium' | 'high'; the schema
//   stores an INTEGER, mapped low=1, medium=2, high=3.
// - characters.role (seed-data.json) becomes one character_appearances
//   row per character in its primary work (migration 0007 backfills the
//   same rows for databases seeded before appearances existed).
// - works.notes / characters.notes have no target column in the Phase 1
//   schema, so they are NOT seeded (no invented derived rows).
// - works.externalLinks ARE seeded into external_references (entityType
//   'work', entityId = work slug) — that table exists for exactly this.
// - entityType values ('work', 'character') are stored exactly as written
//   in the JSON for notes and collection_items.
// - Genre/tag vocabulary rows use a slugified name as id; work_tags and
//   work_genres link works to tags and genres (work_genres arrived with
//   migration 0002 in Phase 2).
// - Insert order follows foreign keys: genres/tags -> works -> work_tags,
//   characters -> relationships, universes -> locations, organizations,
//   events -> event_participants, progress, notes, theories, discussions,
//   collections -> collection_items, external_references.
// - Idempotent: if the works table already has any row, nothing is
//   inserted at all and the run logs "seed: already seeded".

interface SeedWork {
  slug: string;
  title: string;
  originalTitle: string;
  altTitles: string[];
  description: string;
  mediaType: string;
  originCountry?: string | null;
  status: string;
  releaseYear: number | null;
  author: string;
  artist: string;
  studio: string;
  publisher: string;
  rating: number | null;
  genres: string[];
  tags: string[];
  notes: string;
  externalLinks: { label: string; url: string }[];
}

interface SeedCharacter {
  slug: string;
  workSlug: string;
  // Role in the primary work: 'main' | 'supporting' | 'npc'.
  // Missing or out-of-vocabulary values fall back to 'supporting'
  // (see normalizeSeedRole). Only roles the seed data supports are
  // recorded in seed-data.json — nothing is invented here.
  role?: string;
  name: string;
  altNames: string[];
  description: string;
  personality: string;
  abilities: string[];
  affiliations: string[];
  firstAppearance: string;
  notes: string;
  // Infobox ala Fandom (v1.7.8), opsional di seed-data.json.
  gender?: string | null;
  birthDateText?: string | null;
  ageText?: string | null;
  status?: string | null;
  species?: string | null;
  occupationTitle?: string | null;
}

interface SeedRelationship {
  fromSlug: string;
  toSlug: string;
  type: string;
  // Label terstruktur (v1.7.8): wife/girlfriend/crush_unrequited/dll.
  label?: string | null;
  description: string;
}

interface SeedUniverse {
  slug: string;
  name: string;
  description: string;
  workSlug: string;
}

interface SeedLocation {
  slug: string;
  name: string;
  description: string;
  workSlug: string;
  parentSlug: string | null;
}

interface SeedOrganization {
  slug: string;
  name: string;
  description: string;
  workSlug: string;
}

interface SeedEvent {
  slug: string;
  title: string;
  description: string;
  dateText: string;
  sortOrder: number;
  importance: string;
  workSlug: string;
  characterSlugs: string[];
}

interface SeedProgress {
  workSlug: string;
  status: string;
  currentChapter: number | null;
  currentEpisode: number | null;
  notes: string;
}

interface SeedNote {
  title: string;
  bodyMarkdown: string;
  entityType: string;
  entitySlug: string;
  tags: string[];
}

interface SeedTheory {
  title: string;
  body: string;
  status: string;
  evidence: string;
  counterarguments: string;
  workSlug: string;
}

interface SeedDiscussion {
  title: string;
  dateText: string;
  topic: string;
  content: string;
  conclusions: string;
  unresolved: string;
  source: string;
  workSlug: string | null;
}

interface SeedCollectionItem {
  entityType: string;
  entitySlug: string;
}

interface SeedCollection {
  slug: string;
  name: string;
  description: string;
  items: SeedCollectionItem[];
}

interface SeedWikiPage {
  slug: string;
  workSlug: string;
  title: string;
  contentMarkdown: string;
  spoilerLevel?: string;
  sourceVerification?: string;
  sourceUrl?: string | null;
}

interface SeedData {
  works: SeedWork[];
  characters: SeedCharacter[];
  relationships: SeedRelationship[];
  universes: SeedUniverse[];
  locations: SeedLocation[];
  organizations: SeedOrganization[];
  events: SeedEvent[];
  progress: SeedProgress[];
  notes: SeedNote[];
  theories: SeedTheory[];
  discussions: SeedDiscussion[];
  collections: SeedCollection[];
  wikiPages?: SeedWikiPage[];
}

const IMPORTANCE_SCORES: Record<string, number> = {
  low: 1,
  medium: 2,
  high: 3,
};

// Role vocabulary for character_appearances (migration 0007). Anything
// outside it — including a missing role — is 'supporting', the safe
// default, so a typo in seed-data.json can never invent a new role.
const CHARACTER_ROLES = new Set(['main', 'supporting', 'npc']);

function normalizeSeedRole(role: string | undefined): string {
  return role !== undefined && CHARACTER_ROLES.has(role) ? role : 'supporting';
}

function slugifyName(name: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug === '' ? randomUUID() : slug;
}

function loadSeedData(): SeedData {
  const path = fileURLToPath(new URL('./seed-data.json', import.meta.url));
  return JSON.parse(readFileSync(path, 'utf8')) as SeedData;
}

function isMainModule(): boolean {
  const entry = process.argv[1];
  if (entry === undefined) return false;
  return import.meta.url === pathToFileURL(resolve(entry)).href;
}

// Synchronous by design: node:sqlite is a synchronous driver, and the
// Phase 1 seed/migrate helpers are sync too.
export function seed(): void {
  migrate();

  const existing = db.select({ id: works.id }).from(works).limit(1).all();
  if (existing.length > 0) {
    console.log('seed: already seeded');
    return;
  }

  const data = loadSeedData();
  const now = Date.now();

  // Vocabulary first: genres and tags referenced by works.
  const genreNames = new Set<string>();
  const tagNames = new Set<string>();
  for (const work of data.works) {
    for (const genre of work.genres) genreNames.add(genre);
    for (const tag of work.tags) tagNames.add(tag);
  }
  const genreIdByName = new Map<string, string>();
  for (const name of genreNames) genreIdByName.set(name, slugifyName(name));
  const tagIdByName = new Map<string, string>();
  for (const name of tagNames) tagIdByName.set(name, slugifyName(name));

  db.transaction((tx) => {
    if (genreNames.size > 0) {
      tx.insert(genres)
        .values(
          [...genreNames].map((name) => ({
            id: genreIdByName.get(name) ?? slugifyName(name),
            name,
            createdAt: now,
            updatedAt: now,
          })),
        )
        .onConflictDoNothing()
        .run();
    }
    if (tagNames.size > 0) {
      tx.insert(tags)
        .values(
          [...tagNames].map((name) => ({
            id: tagIdByName.get(name) ?? slugifyName(name),
            name,
            createdAt: now,
            updatedAt: now,
          })),
        )
        .onConflictDoNothing()
        .run();
    }

    tx.insert(works)
      .values(
        data.works.map((work) => ({
          id: work.slug,
          title: work.title,
          originalTitle: work.originalTitle,
          altTitles: work.altTitles,
          description: work.description,
          mediaType: work.mediaType,
          originCountry: work.originCountry ?? null,
          status: work.status,
          releaseYear: work.releaseYear,
          author: work.author,
          artist: work.artist,
          studio: work.studio,
          publisher: work.publisher,
          rating: work.rating === null ? null : Math.round(work.rating * 10),
          coverPath: null,
          createdAt: now,
          updatedAt: now,
        })),
      )
      .run();

    const workTagRows = data.works.flatMap((work) =>
      work.tags.map((tag) => ({
        id: randomUUID(),
        workId: work.slug,
        tagId: tagIdByName.get(tag) ?? slugifyName(tag),
        createdAt: now,
      })),
    );
    if (workTagRows.length > 0) {
      tx.insert(workTags).values(workTagRows).onConflictDoNothing().run();
    }

    const workGenreRows = data.works.flatMap((work) =>
      work.genres.map((genre) => ({
        id: randomUUID(),
        workId: work.slug,
        genreId: genreIdByName.get(genre) ?? slugifyName(genre),
        createdAt: now,
      })),
    );
    if (workGenreRows.length > 0) {
      tx.insert(workGenres).values(workGenreRows).onConflictDoNothing().run();
    }

    tx.insert(characters)
      .values(
        data.characters.map((character) => ({
          id: character.slug,
          workId: character.workSlug,
          name: character.name,
          altNames: character.altNames,
          portraitPath: null,
          description: character.description,
          personality: character.personality,
          abilities: character.abilities,
          affiliations: character.affiliations,
          firstAppearance: character.firstAppearance,
          gender: character.gender ?? null,
          birthDateText: character.birthDateText ?? null,
          ageText: character.ageText ?? null,
          status: character.status ?? null,
          species: character.species ?? null,
          occupationTitle: character.occupationTitle ?? null,
          // Karakter seed adalah kurasi user = penting (v1.7.8).
          detailImportant: 1,
          createdAt: now,
          updatedAt: now,
        })),
      )
      .run();

    // One appearance per character in its primary work, carrying the
    // role from seed-data.json (migration 0007 does the same backfill
    // for databases seeded before this existed).
    tx.insert(characterAppearances)
      .values(
        data.characters.map((character) => ({
          id: randomUUID(),
          characterId: character.slug,
          workId: character.workSlug,
          role: normalizeSeedRole(character.role),
          firstAppearance: character.firstAppearance || null,
          createdAt: now,
        })),
      )
      .onConflictDoNothing()
      .run();

    if (data.relationships.length > 0) {
      tx.insert(characterRelationships)
        .values(
          data.relationships.map((rel) => ({
            id: randomUUID(),
            fromId: rel.fromSlug,
            toId: rel.toSlug,
            type: rel.type,
            label: rel.label ?? null,
            description: rel.description,
            createdAt: now,
            updatedAt: now,
          })),
        )
        .run();
    }

    if (data.universes.length > 0) {
      tx.insert(universes)
        .values(
          data.universes.map((universe) => ({
            id: universe.slug,
            name: universe.name,
            description: universe.description,
            workId: universe.workSlug,
            createdAt: now,
            updatedAt: now,
          })),
        )
        .run();
    }

    // Each universe belongs to one work (universes.workSlug). Locations,
    // organizations and events carry only workSlug in the JSON, so their
    // universe is derived from the universe of the same work — no invented
    // links: a row whose work has no universe keeps universeId null.
    const universeIdByWorkSlug = new Map(
      data.universes.map((universe) => [universe.workSlug, universe.slug]),
    );

    if (data.locations.length > 0) {
      tx.insert(locations)
        .values(
          data.locations.map((location) => ({
            id: location.slug,
            name: location.name,
            description: location.description,
            universeId: universeIdByWorkSlug.get(location.workSlug) ?? null,
            parentId: location.parentSlug,
            workId: location.workSlug,
            createdAt: now,
            updatedAt: now,
          })),
        )
        .run();
    }

    if (data.organizations.length > 0) {
      tx.insert(organizations)
        .values(
          data.organizations.map((org) => ({
            id: org.slug,
            name: org.name,
            description: org.description,
            universeId: universeIdByWorkSlug.get(org.workSlug) ?? null,
            parentId: null,
            workId: org.workSlug,
            createdAt: now,
            updatedAt: now,
          })),
        )
        .run();
    }

    if (data.events.length > 0) {
      tx.insert(events)
        .values(
          data.events.map((event) => ({
            id: event.slug,
            universeId: universeIdByWorkSlug.get(event.workSlug) ?? null,
            workId: event.workSlug,
            title: event.title,
            description: event.description,
            dateText: event.dateText,
            sortOrder: event.sortOrder,
            importance: IMPORTANCE_SCORES[event.importance] ?? 0,
            createdAt: now,
            updatedAt: now,
          })),
        )
        .run();
    }

    const participantRows = data.events.flatMap((event) =>
      event.characterSlugs.map((characterSlug) => ({
        id: randomUUID(),
        eventId: event.slug,
        characterId: characterSlug,
        role: null,
        createdAt: now,
      })),
    );
    if (participantRows.length > 0) {
      tx.insert(eventParticipants).values(participantRows).onConflictDoNothing().run();
    }

    if (data.progress.length > 0) {
      tx.insert(readingProgress)
        .values(
          data.progress.map((progress) => ({
            id: randomUUID(),
            workId: progress.workSlug,
            status: progress.status,
            currentChapter: progress.currentChapter,
            currentEpisode: progress.currentEpisode,
            currentVolume: null,
            currentSeason: null,
            startedAt: null,
            completedAt: null,
            rating: null,
            notes: progress.notes,
            createdAt: now,
            updatedAt: now,
          })),
        )
        .run();
    }

    if (data.notes.length > 0) {
      tx.insert(notes)
        .values(
          data.notes.map((note) => ({
            id: randomUUID(),
            entityType: note.entityType,
            entityId: note.entitySlug,
            title: note.title,
            bodyMarkdown: note.bodyMarkdown,
            tags: note.tags,
            createdAt: now,
            updatedAt: now,
          })),
        )
        .run();
    }

    if (data.theories.length > 0) {
      tx.insert(theories)
        .values(
          data.theories.map((theory) => ({
            id: randomUUID(),
            workId: theory.workSlug,
            title: theory.title,
            body: theory.body,
            status: theory.status,
            evidence: theory.evidence,
            counterarguments: theory.counterarguments,
            createdAt: now,
            updatedAt: now,
          })),
        )
        .run();
    }

    if (data.discussions.length > 0) {
      tx.insert(discussions)
        .values(
          data.discussions.map((discussion) => ({
            id: randomUUID(),
            title: discussion.title,
            dateText: discussion.dateText,
            workId: discussion.workSlug,
            topic: discussion.topic,
            content: discussion.content,
            conclusions: discussion.conclusions,
            unresolved: discussion.unresolved,
            source: discussion.source,
            createdAt: now,
            updatedAt: now,
          })),
        )
        .run();
    }

    if (data.collections.length > 0) {
      tx.insert(collections)
        .values(
          data.collections.map((collection) => ({
            id: collection.slug,
            name: collection.name,
            description: collection.description,
            createdAt: now,
            updatedAt: now,
          })),
        )
        .run();
    }

    const collectionItemRows = data.collections.flatMap((collection) =>
      collection.items.map((item) => ({
        id: randomUUID(),
        collectionId: collection.slug,
        entityType: item.entityType,
        entityId: item.entitySlug,
        createdAt: now,
      })),
    );
    if (collectionItemRows.length > 0) {
      tx.insert(collectionItems).values(collectionItemRows).onConflictDoNothing().run();
    }

    const seedWikiPages = data.wikiPages ?? [];
    if (seedWikiPages.length > 0) {
      tx.insert(wikiPages)
        .values(
          seedWikiPages.map((page) => ({
            id: page.slug,
            workId: page.workSlug,
            title: page.title,
            contentMarkdown: page.contentMarkdown,
            spoilerLevel: page.spoilerLevel ?? 'mild',
            sourceChapter: null,
            sourceEpisode: null,
            sourceUrl: page.sourceUrl ?? null,
            sourceVerification: page.sourceVerification ?? 'community',
            createdAt: now,
            updatedAt: now,
          })),
        )
        .onConflictDoNothing()
        .run();
    }

    const externalLinkRows = data.works.flatMap((work) =>
      work.externalLinks.map((link) => ({
        id: randomUUID(),
        entityType: 'work',
        entityId: work.slug,
        label: link.label,
        url: link.url,
        createdAt: now,
        updatedAt: now,
      })),
    );
    if (externalLinkRows.length > 0) {
      tx.insert(externalReferences).values(externalLinkRows).run();
    }
  });

  console.log(
    `seed: done (works=${data.works.length}, characters=${data.characters.length}, ` +
      `appearances=${data.characters.length}, ` +
      `relationships=${data.relationships.length}, universes=${data.universes.length}, ` +
      `locations=${data.locations.length}, organizations=${data.organizations.length}, ` +
      `events=${data.events.length}, progress=${data.progress.length}, ` +
      `notes=${data.notes.length}, theories=${data.theories.length}, ` +
      `discussions=${data.discussions.length}, collections=${data.collections.length}, ` +
      `wikiPages=${(data.wikiPages ?? []).length})`,
  );
}

if (isMainModule()) {
  try {
    seed();
  } catch (err) {
    console.error('seed: failed', err);
    process.exit(1);
  }
}
