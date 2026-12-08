import { z } from "zod";

/* ------------------------------------------------------------------ */
/* Constants                                                           */
/* ------------------------------------------------------------------ */

export const MEDIA_TYPES = [
  "novel",
  "light_novel",
  "manga",
  "manhwa",
  "manhua",
  "anime",
  "movie",
  "series",
  "drama",
  "game",
  "other",
] as const;

export const WORK_STATUSES = [
  "planned",
  "reading",
  "watching",
  "completed",
  "paused",
  "dropped",
  "on_hold",
] as const;

export const PROGRESS_STATUSES = [
  "planned",
  "reading",
  "watching",
  "completed",
  "paused",
  "dropped",
  "on_hold",
] as const;

export const RELATIONSHIP_TYPES = [
  "family",
  "friend",
  "enemy",
  "rival",
  "mentor",
  "student",
  "partner",
  "other",
] as const;

export const THEORY_STATUSES = [
  "open",
  "unconfirmed",
  "confirmed",
  "refuted",
] as const;

export type MediaType = (typeof MEDIA_TYPES)[number];
export type WorkStatus = (typeof WORK_STATUSES)[number];
export type ProgressStatus = (typeof PROGRESS_STATUSES)[number];
export type RelationshipType = (typeof RELATIONSHIP_TYPES)[number];
export type TheoryStatus = (typeof THEORY_STATUSES)[number];

/* ------------------------------------------------------------------ */
/* Input schemas (zod)                                                 */
/* ------------------------------------------------------------------ */

/* NOTE (Phase 2 fix): these schemas mirror the Drizzle schema in
 * apps/api/src/db/schema.ts exactly. Field names are the DB column
 * names in camelCase (mediaType, releaseYear, coverPath), ratings are
 * 0-100, and ids are plain strings because seeded ids are slugs, not
 * UUIDs. Earlier versions used different names (type/year/coverUrl,
 * rating 0-10, uuid ids) and drifted from the database; do not bring
 * those back. Timestamps in DTOs are ISO strings; the API converts
 * the epoch-millisecond integers stored in the DB. */

const mediaTypeSchema = z.enum(MEDIA_TYPES);
const workStatusSchema = z.enum(WORK_STATUSES);
const progressStatusSchema = z.enum(PROGRESS_STATUSES);
const relationshipTypeSchema = z.enum(RELATIONSHIP_TYPES);
const theoryStatusSchema = z.enum(THEORY_STATUSES);

export const WorkInput = z.object({
  title: z.string().min(1, "title is required").max(500),
  originalTitle: z.string().max(500).optional(),
  altTitles: z.array(z.string().max(500)).max(20).optional(),
  description: z.string().max(10000).optional(),
  mediaType: mediaTypeSchema,
  status: workStatusSchema.default("planned"),
  releaseYear: z.number().int().min(1800).max(2100).optional(),
  author: z.string().max(300).optional(),
  artist: z.string().max(300).optional(),
  studio: z.string().max(300).optional(),
  publisher: z.string().max(300).optional(),
  rating: z.number().int().min(0).max(100).optional(),
  coverPath: z.string().max(500).optional(),
  genres: z.array(z.string().max(100)).max(50).optional(),
  tags: z.array(z.string().max(100)).max(50).optional(),
});

export const CharacterInput = z.object({
  name: z.string().min(1, "name is required").max(300),
  workId: z.string().max(200).optional(),
  altNames: z.array(z.string().max(300)).max(20).optional(),
  portraitPath: z.string().max(500).optional(),
  description: z.string().max(10000).optional(),
  personality: z.string().max(10000).optional(),
  abilities: z.array(z.string().max(300)).max(50).optional(),
  affiliations: z.array(z.string().max(300)).max(50).optional(),
  firstAppearance: z.string().max(300).optional(),
  tags: z.array(z.string().max(100)).max(50).optional(),
});

export const UniverseInput = z.object({
  name: z.string().min(1, "name is required").max(300),
  description: z.string().max(10000).optional(),
  rules: z.string().max(10000).optional(),
});

export const EventInput = z.object({
  title: z.string().min(1, "title is required").max(500),
  workId: z.string().max(200).optional(),
  universeId: z.string().max(200).optional(),
  date: z.string().max(100).optional(),
  sortOrder: z.number().int().optional(),
  description: z.string().max(10000).optional(),
  spoiler: z.boolean().default(false),
});

export const NoteInput = z.object({
  title: z.string().min(1, "title is required").max(500),
  body: z.string().min(1, "body is required").max(50000),
  workId: z.string().max(200).optional(),
  characterId: z.string().max(200).optional(),
  universeId: z.string().max(200).optional(),
  tags: z.array(z.string().max(100)).max(50).optional(),
});

export const TheoryInput = z.object({
  title: z.string().min(1, "title is required").max(500),
  body: z.string().min(1, "body is required").max(50000),
  status: theoryStatusSchema.default("open"),
  workId: z.string().max(200).optional(),
  characterId: z.string().max(200).optional(),
  universeId: z.string().max(200).optional(),
  evidence: z.string().max(20000).optional(),
});

export const DiscussionInput = z.object({
  title: z.string().min(1, "title is required").max(500),
  body: z.string().min(1, "body is required").max(50000),
  workId: z.string().max(200).optional(),
  source: z.string().max(300).optional(),
  sourceUrl: z.string().url().optional(),
  tags: z.array(z.string().max(100)).max(50).optional(),
});

export const CollectionInput = z.object({
  name: z.string().min(1, "name is required").max(300),
  description: z.string().max(10000).optional(),
  workIds: z.array(z.string().max(200)).max(500).optional(),
});

export const ProgressInput = z.object({
  workId: z.string().max(200),
  status: progressStatusSchema,
  currentChapter: z.number().int().min(0).optional(),
  currentEpisode: z.number().int().min(0).optional(),
  currentVolume: z.number().int().min(0).optional(),
  currentSeason: z.number().int().min(0).optional(),
  rating: z.number().int().min(0).max(100).optional(),
  notes: z.string().max(5000).optional(),
});

/* ------------------------------------------------------------------ */
/* DTO types                                                           */
/* ------------------------------------------------------------------ */

export interface Work {
  id: string;
  title: string;
  originalTitle?: string;
  altTitles: string[];
  description: string;
  mediaType: MediaType;
  status: WorkStatus;
  releaseYear?: number;
  author: string;
  artist: string;
  studio: string;
  publisher: string;
  rating?: number;
  coverPath?: string;
  genres: string[];
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

export interface Character {
  id: string;
  name: string;
  workId?: string;
  altNames: string[];
  portraitPath?: string;
  description: string;
  personality: string;
  abilities: string[];
  affiliations: string[];
  firstAppearance?: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

export interface Universe {
  id: string;
  name: string;
  description?: string;
  rules?: string;
  createdAt: string;
  updatedAt: string;
}

export interface TimelineEvent {
  id: string;
  title: string;
  workId?: string;
  universeId?: string;
  date?: string;
  sortOrder?: number;
  description?: string;
  spoiler: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Note {
  id: string;
  title: string;
  body: string;
  workId?: string;
  characterId?: string;
  universeId?: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

export interface Theory {
  id: string;
  title: string;
  body: string;
  status: TheoryStatus;
  workId?: string;
  characterId?: string;
  universeId?: string;
  evidence?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Discussion {
  id: string;
  title: string;
  body: string;
  workId?: string;
  source?: string;
  sourceUrl?: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

export interface Collection {
  id: string;
  name: string;
  description?: string;
  workIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface Progress {
  id: string;
  workId: string;
  status: ProgressStatus;
  currentChapter?: number;
  currentEpisode?: number;
  currentVolume?: number;
  rating?: number;
  note?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CharacterRelationship {
  id: string;
  fromCharacterId: string;
  toCharacterId: string;
  type: RelationshipType;
  description?: string;
}

export interface DashboardStats {
  works: number;
  characters: number;
  universes: number;
  events: number;
  notes: number;
  discussions: number;
  theories: number;
  inProgress: number;
  completed: number;
  recentlyAdded: Array<{ id: string; title: string; type: MediaType }>;
}

/* ------------------------------------------------------------------ */
/* Generic API shapes                                                  */
/* ------------------------------------------------------------------ */

export interface Pagination<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface ApiError {
  error: {
    code: string;
    message: string;
  };
}
