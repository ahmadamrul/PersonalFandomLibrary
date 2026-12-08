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

const mediaTypeSchema = z.enum(MEDIA_TYPES);
const workStatusSchema = z.enum(WORK_STATUSES);
const progressStatusSchema = z.enum(PROGRESS_STATUSES);
const relationshipTypeSchema = z.enum(RELATIONSHIP_TYPES);
const theoryStatusSchema = z.enum(THEORY_STATUSES);

export const WorkInput = z.object({
  title: z.string().min(1, "title is required").max(500),
  type: mediaTypeSchema,
  status: workStatusSchema.default("planned"),
  author: z.string().max(300).optional(),
  year: z.number().int().min(1900).max(2100).optional(),
  description: z.string().max(10000).optional(),
  coverUrl: z.string().url().optional(),
  universeId: z.string().uuid().optional(),
  rating: z.number().int().min(0).max(10).optional(),
  tags: z.array(z.string().max(100)).max(50).optional(),
});

export const CharacterInput = z.object({
  name: z.string().min(1, "name is required").max(300),
  workId: z.string().uuid().optional(),
  universeId: z.string().uuid().optional(),
  role: z.string().max(200).optional(),
  description: z.string().max(10000).optional(),
  imageUrl: z.string().url().optional(),
  tags: z.array(z.string().max(100)).max(50).optional(),
});

export const UniverseInput = z.object({
  name: z.string().min(1, "name is required").max(300),
  description: z.string().max(10000).optional(),
  rules: z.string().max(10000).optional(),
});

export const EventInput = z.object({
  title: z.string().min(1, "title is required").max(500),
  workId: z.string().uuid().optional(),
  universeId: z.string().uuid().optional(),
  date: z.string().max(100).optional(),
  sortOrder: z.number().int().optional(),
  description: z.string().max(10000).optional(),
  spoiler: z.boolean().default(false),
});

export const NoteInput = z.object({
  title: z.string().min(1, "title is required").max(500),
  body: z.string().min(1, "body is required").max(50000),
  workId: z.string().uuid().optional(),
  characterId: z.string().uuid().optional(),
  universeId: z.string().uuid().optional(),
  tags: z.array(z.string().max(100)).max(50).optional(),
});

export const TheoryInput = z.object({
  title: z.string().min(1, "title is required").max(500),
  body: z.string().min(1, "body is required").max(50000),
  status: theoryStatusSchema.default("open"),
  workId: z.string().uuid().optional(),
  characterId: z.string().uuid().optional(),
  universeId: z.string().uuid().optional(),
  evidence: z.string().max(20000).optional(),
});

export const DiscussionInput = z.object({
  title: z.string().min(1, "title is required").max(500),
  body: z.string().min(1, "body is required").max(50000),
  workId: z.string().uuid().optional(),
  source: z.string().max(300).optional(),
  sourceUrl: z.string().url().optional(),
  tags: z.array(z.string().max(100)).max(50).optional(),
});

export const CollectionInput = z.object({
  name: z.string().min(1, "name is required").max(300),
  description: z.string().max(10000).optional(),
  workIds: z.array(z.string().uuid()).max(500).optional(),
});

export const ProgressInput = z.object({
  workId: z.string().uuid(),
  status: progressStatusSchema,
  currentChapter: z.number().int().min(0).optional(),
  currentEpisode: z.number().int().min(0).optional(),
  currentVolume: z.number().int().min(0).optional(),
  rating: z.number().int().min(0).max(10).optional(),
  note: z.string().max(5000).optional(),
});

/* ------------------------------------------------------------------ */
/* DTO types                                                           */
/* ------------------------------------------------------------------ */

export interface Work {
  id: string;
  title: string;
  type: MediaType;
  status: WorkStatus;
  author?: string;
  year?: number;
  description?: string;
  coverUrl?: string;
  universeId?: string;
  rating?: number;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

export interface Character {
  id: string;
  name: string;
  workId?: string;
  universeId?: string;
  role?: string;
  description?: string;
  imageUrl?: string;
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
