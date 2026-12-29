import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { config } from '../config.js';
import { db } from '../db/index.js';
import {
  characterAppearances,
  characterRelationships,
  characters,
  eventParticipants,
  events,
  locations,
  organizations,
  theories,
  universes,
  works,
} from '../db/schema.js';
import { formatZodError, sendError } from '../lib/errors.js';

// ---------------------------------------------------------------------------
// Knowledge Graph API (Phase 7)
// ---------------------------------------------------------------------------
// How the traversal works:
// - The graph is built FROM THE DATABASE on every request (no hardcoded
//   nodes/edges, no cache). All source rows are loaded once — the library
//   is a small personal dataset (tens of rows per table), so a full scan
//   per request is cheaper than N+1 lookups and stays far below the node
//   limit. If the library ever grows to thousands of rows, this must
//   become a scoped query (filter the SQL by workId/universeId first).
// - Node ids are prefixed with their type (`work:overgeared`,
//   `character:grid`, ...) so ids can never collide across tables.
// - Edges (all directed, `from` -> `to`):
//     character -> work        belongs_to   (characters.work_id)
//     character -> work        appears_in   (character_appearances row)
//     work      -> universe    in_universe  (universes.work_id)
//     location  -> universe    in_universe  (locations.universe_id)
//     organization -> universe in_universe  (organizations.universe_id)
//     event     -> universe    in_universe  (events.universe_id)
//     location  -> work        belongs_to   (locations.work_id)
//     organization -> work     belongs_to   (organizations.work_id)
//     event     -> work        belongs_to   (events.work_id)
//     theory    -> work        about        (theories.work_id)
//     character -> event       participates_in (event_participants row)
//     character -> character   <rel type>   (character_relationships row,
//                                            directed as stored)
//     parent location/org -> child  contains (parent_id)
// - Traversal is breadth-first from the seed nodes, one hop per depth
//   level. depth=1 returns the seeds + their direct neighbours; depth=2
//   expands one further hop from every depth-1 node. There is no
//   depth>=3: two hops already reach, e.g., universe -> work ->
//   characters, and deeper walks on a densely linked library explode.
// - Node limit: `limit` (default 100, hard range 1-300, out of range is
//   a 400 — not silently clamped, so a client that asked for 500 knows
//   it did not get 500). Nodes are kept in BFS discovery order (seeds
//   first, then depth-1 neighbours sorted by type+id, then depth-2 the
//   same way); when the graph is bigger than the limit the tail is cut
//   and every edge touching a cut node is dropped with it.
// - Seed selection:
//     no filter      -> all works + all characters + all universes, with
//                       the relationships / belongs_to / in_universe
//                       edges between them. Locations, organizations,
//                       events and theories are left out on purpose:
//                       including them unfiltered would blow the default
//                       limit on any real library.
//     ?workId=X      -> the work + its direct neighbours (characters,
//                       universe, theories, locations, organizations,
//                       events).
//     ?universeId=X  -> the universe + its direct neighbours (its work,
//                       locations, organizations, events).
//     both           -> the union of both seed sets.
//   An unknown workId/universeId is a 404, not an empty graph.
// - GET /api/graph/character/:id is the ego-graph for one character:
//   the character + its direct relationships in BOTH directions (same
//   rule as the character detail endpoint) + the counterpart characters
//   + its work(s) (primary work_id + appearances). No depth parameter:
//   it is exactly one hop by definition.

export type GraphNodeType =
  'work' | 'character' | 'universe' | 'location' | 'organization' | 'event' | 'theory';

export interface GraphNode {
  id: string;
  type: GraphNodeType;
  label: string;
  workId?: string;
}

export interface GraphEdge {
  id: string;
  from: string;
  to: string;
  type: string;
  label?: string;
}

interface GraphData {
  works: { id: string; title: string }[];
  characters: { id: string; name: string; workId: string | null }[];
  universes: { id: string; name: string; workId: string | null }[];
  locations: {
    id: string;
    name: string;
    universeId: string | null;
    parentId: string | null;
    workId: string | null;
  }[];
  organizations: {
    id: string;
    name: string;
    universeId: string | null;
    parentId: string | null;
    workId: string | null;
  }[];
  events: {
    id: string;
    title: string;
    universeId: string | null;
    workId: string | null;
  }[];
  theories: { id: string; title: string; workId: string | null }[];
  relationships: {
    id: string;
    fromId: string;
    toId: string;
    type: string;
    description: string | null;
  }[];
  appearances: { id: string; characterId: string; workId: string }[];
  participants: { id: string; eventId: string; characterId: string }[];
}

function nodeId(type: GraphNodeType, rawId: string): string {
  return `${type}:${rawId}`;
}

function parseNodeId(id: string): { type: GraphNodeType; rawId: string } | null {
  const idx = id.indexOf(':');
  if (idx <= 0) return null;
  const type = id.slice(0, idx) as GraphNodeType;
  const rawId = id.slice(idx + 1);
  if (
    type !== 'work' &&
    type !== 'character' &&
    type !== 'universe' &&
    type !== 'location' &&
    type !== 'organization' &&
    type !== 'event' &&
    type !== 'theory'
  ) {
    return null;
  }
  return { type, rawId };
}

async function loadGraphData(): Promise<GraphData> {
  const [
    worksRows,
    charactersRows,
    universesRows,
    locationsRows,
    organizationsRows,
    eventsRows,
    theoriesRows,
    relationshipsRows,
    appearancesRows,
    participantsRows,
  ] = await Promise.all([
    db.select({ id: works.id, title: works.title }).from(works),
    db
      .select({ id: characters.id, name: characters.name, workId: characters.workId })
      .from(characters),
    db.select({ id: universes.id, name: universes.name, workId: universes.workId }).from(universes),
    db
      .select({
        id: locations.id,
        name: locations.name,
        universeId: locations.universeId,
        parentId: locations.parentId,
        workId: locations.workId,
      })
      .from(locations),
    db
      .select({
        id: organizations.id,
        name: organizations.name,
        universeId: organizations.universeId,
        parentId: organizations.parentId,
        workId: organizations.workId,
      })
      .from(organizations),
    db
      .select({
        id: events.id,
        title: events.title,
        universeId: events.universeId,
        workId: events.workId,
      })
      .from(events),
    db.select({ id: theories.id, title: theories.title, workId: theories.workId }).from(theories),
    db
      .select({
        id: characterRelationships.id,
        fromId: characterRelationships.fromId,
        toId: characterRelationships.toId,
        type: characterRelationships.type,
        label: characterRelationships.label,
        description: characterRelationships.description,
      })
      .from(characterRelationships),
    db
      .select({
        id: characterAppearances.id,
        characterId: characterAppearances.characterId,
        workId: characterAppearances.workId,
      })
      .from(characterAppearances),
    db
      .select({
        id: eventParticipants.id,
        eventId: eventParticipants.eventId,
        characterId: eventParticipants.characterId,
      })
      .from(eventParticipants),
  ]);
  return {
    works: worksRows,
    characters: charactersRows,
    universes: universesRows,
    locations: locationsRows,
    organizations: organizationsRows,
    events: eventsRows,
    theories: theoriesRows,
    relationships: relationshipsRows,
    appearances: appearancesRows,
    participants: participantsRows,
  };
}

// Every direct neighbour of one node, as (neighbour node, connecting
// edge) pairs. Neighbours are returned sorted by (type, id) so BFS
// discovery order — and therefore which nodes survive the limit cut —
// is deterministic.
function neighboursOf(data: GraphData, node: GraphNode): { node: GraphNode; edge: GraphEdge }[] {
  const parsed = parseNodeId(node.id);
  if (parsed === null) return [];
  const { type, rawId } = parsed;
  const out: { node: GraphNode; edge: GraphEdge }[] = [];
  const workById = new Map(data.works.map((w) => [w.id, w]));
  const characterById = new Map(data.characters.map((c) => [c.id, c]));
  const universeById = new Map(data.universes.map((u) => [u.id, u]));
  const locationById = new Map(data.locations.map((l) => [l.id, l]));
  const organizationById = new Map(data.organizations.map((o) => [o.id, o]));
  const eventById = new Map(data.events.map((e) => [e.id, e]));

  const pushWork = (workId: string | null, edge: GraphEdge): void => {
    if (workId === null) return;
    const work = workById.get(workId);
    if (work !== undefined) {
      out.push({ node: { id: nodeId('work', work.id), type: 'work', label: work.title }, edge });
    }
  };
  const pushCharacter = (characterId: string, edge: GraphEdge): void => {
    const character = characterById.get(characterId);
    if (character !== undefined) {
      out.push({
        node: {
          id: nodeId('character', character.id),
          type: 'character',
          label: character.name,
          ...(character.workId === null ? {} : { workId: character.workId }),
        },
        edge,
      });
    }
  };

  if (type === 'character') {
    const character = characterById.get(rawId);
    if (character?.workId !== null && character?.workId !== undefined) {
      pushWork(character.workId, {
        id: `belongs:${rawId}:${character.workId}`,
        from: node.id,
        to: nodeId('work', character.workId),
        type: 'belongs_to',
      });
    }
    for (const appearance of data.appearances.filter((a) => a.characterId === rawId)) {
      pushWork(appearance.workId, {
        id: `appears:${appearance.id}`,
        from: node.id,
        to: nodeId('work', appearance.workId),
        type: 'appears_in',
      });
    }
    for (const rel of data.relationships.filter((r) => r.fromId === rawId || r.toId === rawId)) {
      const otherId = rel.fromId === rawId ? rel.toId : rel.fromId;
      const other = characterById.get(otherId);
      if (other !== undefined) {
        out.push({
          node: {
            id: nodeId('character', other.id),
            type: 'character',
            label: other.name,
            ...(other.workId === null ? {} : { workId: other.workId }),
          },
          edge: {
            id: `rel:${rel.id}`,
            from: nodeId('character', rel.fromId),
            to: nodeId('character', rel.toId),
            type: rel.type,
            ...(rel.description === null ? {} : { label: rel.description }),
          },
        });
      }
    }
    for (const part of data.participants.filter((p) => p.characterId === rawId)) {
      const event = eventById.get(part.eventId);
      if (event !== undefined) {
        out.push({
          node: { id: nodeId('event', event.id), type: 'event', label: event.title },
          edge: {
            id: `participates:${part.id}`,
            from: node.id,
            to: nodeId('event', event.id),
            type: 'participates_in',
          },
        });
      }
    }
  } else if (type === 'work') {
    for (const character of data.characters.filter((c) => c.workId === rawId)) {
      pushCharacter(character.id, {
        id: `belongs:${character.id}:${rawId}`,
        from: nodeId('character', character.id),
        to: node.id,
        type: 'belongs_to',
      });
    }
    for (const appearance of data.appearances.filter((a) => a.workId === rawId)) {
      pushCharacter(appearance.characterId, {
        id: `appears:${appearance.id}`,
        from: nodeId('character', appearance.characterId),
        to: node.id,
        type: 'appears_in',
      });
    }
    for (const universe of data.universes.filter((u) => u.workId === rawId)) {
      out.push({
        node: { id: nodeId('universe', universe.id), type: 'universe', label: universe.name },
        edge: {
          id: `work-universe:${rawId}:${universe.id}`,
          from: node.id,
          to: nodeId('universe', universe.id),
          type: 'in_universe',
        },
      });
    }
    for (const theory of data.theories.filter((t) => t.workId === rawId)) {
      out.push({
        node: {
          id: nodeId('theory', theory.id),
          type: 'theory',
          label: theory.title,
          workId: rawId,
        },
        edge: {
          id: `about:${theory.id}`,
          from: nodeId('theory', theory.id),
          to: node.id,
          type: 'about',
        },
      });
    }
    for (const location of data.locations.filter((l) => l.workId === rawId)) {
      out.push({
        node: {
          id: nodeId('location', location.id),
          type: 'location',
          label: location.name,
          workId: rawId,
        },
        edge: {
          id: `belongs:location:${location.id}:${rawId}`,
          from: nodeId('location', location.id),
          to: node.id,
          type: 'belongs_to',
        },
      });
    }
    for (const org of data.organizations.filter((o) => o.workId === rawId)) {
      out.push({
        node: {
          id: nodeId('organization', org.id),
          type: 'organization',
          label: org.name,
          workId: rawId,
        },
        edge: {
          id: `belongs:organization:${org.id}:${rawId}`,
          from: nodeId('organization', org.id),
          to: node.id,
          type: 'belongs_to',
        },
      });
    }
    for (const event of data.events.filter((e) => e.workId === rawId)) {
      out.push({
        node: { id: nodeId('event', event.id), type: 'event', label: event.title },
        edge: {
          id: `belongs:event:${event.id}:${rawId}`,
          from: nodeId('event', event.id),
          to: node.id,
          type: 'belongs_to',
        },
      });
    }
  } else if (type === 'universe') {
    const universe = universeById.get(rawId);
    if (universe?.workId !== null && universe?.workId !== undefined) {
      pushWork(universe.workId, {
        id: `work-universe:${universe.workId}:${rawId}`,
        from: nodeId('work', universe.workId),
        to: node.id,
        type: 'in_universe',
      });
    }
    for (const location of data.locations.filter((l) => l.universeId === rawId)) {
      out.push({
        node: {
          id: nodeId('location', location.id),
          type: 'location',
          label: location.name,
          ...(location.workId === null ? {} : { workId: location.workId }),
        },
        edge: {
          id: `in-universe:location:${location.id}:${rawId}`,
          from: nodeId('location', location.id),
          to: node.id,
          type: 'in_universe',
        },
      });
    }
    for (const org of data.organizations.filter((o) => o.universeId === rawId)) {
      out.push({
        node: {
          id: nodeId('organization', org.id),
          type: 'organization',
          label: org.name,
          ...(org.workId === null ? {} : { workId: org.workId }),
        },
        edge: {
          id: `in-universe:organization:${org.id}:${rawId}`,
          from: nodeId('organization', org.id),
          to: node.id,
          type: 'in_universe',
        },
      });
    }
    for (const event of data.events.filter((e) => e.universeId === rawId)) {
      out.push({
        node: { id: nodeId('event', event.id), type: 'event', label: event.title },
        edge: {
          id: `in-universe:event:${event.id}:${rawId}`,
          from: nodeId('event', event.id),
          to: node.id,
          type: 'in_universe',
        },
      });
    }
  } else if (type === 'location' || type === 'organization') {
    const row = type === 'location' ? locationById.get(rawId) : organizationById.get(rawId);
    if (row === undefined) return out;
    const siblings = type === 'location' ? data.locations : data.organizations;
    if (row.parentId !== null) {
      const parent = siblings.find((s) => s.id === row.parentId);
      if (parent !== undefined) {
        out.push({
          node: {
            id: nodeId(type, parent.id),
            type,
            label: parent.name,
            ...(parent.workId === null ? {} : { workId: parent.workId }),
          },
          edge: {
            id: `contains:${type}:${parent.id}:${rawId}`,
            from: nodeId(type, parent.id),
            to: node.id,
            type: 'contains',
          },
        });
      }
    }
    for (const child of siblings.filter((s) => s.parentId === rawId)) {
      out.push({
        node: {
          id: nodeId(type, child.id),
          type,
          label: child.name,
          ...(child.workId === null ? {} : { workId: child.workId }),
        },
        edge: {
          id: `contains:${type}:${rawId}:${child.id}`,
          from: node.id,
          to: nodeId(type, child.id),
          type: 'contains',
        },
      });
    }
    if (row.universeId !== null) {
      const universe = universeById.get(row.universeId);
      if (universe !== undefined) {
        out.push({
          node: { id: nodeId('universe', universe.id), type: 'universe', label: universe.name },
          edge: {
            id: `in-universe:${type}:${rawId}:${row.universeId}`,
            from: node.id,
            to: nodeId('universe', universe.id),
            type: 'in_universe',
          },
        });
      }
    }
    pushWork(row.workId, {
      id: `belongs:${type}:${rawId}:${row.workId ?? ''}`,
      from: node.id,
      to: nodeId('work', row.workId ?? ''),
      type: 'belongs_to',
    });
  } else if (type === 'event') {
    const event = eventById.get(rawId);
    if (event === undefined) return out;
    for (const part of data.participants.filter((p) => p.eventId === rawId)) {
      pushCharacter(part.characterId, {
        id: `participates:${part.id}`,
        from: nodeId('character', part.characterId),
        to: node.id,
        type: 'participates_in',
      });
    }
    if (event.universeId !== null) {
      const universe = universeById.get(event.universeId);
      if (universe !== undefined) {
        out.push({
          node: { id: nodeId('universe', universe.id), type: 'universe', label: universe.name },
          edge: {
            id: `in-universe:event:${rawId}:${event.universeId}`,
            from: node.id,
            to: nodeId('universe', universe.id),
            type: 'in_universe',
          },
        });
      }
    }
    pushWork(event.workId, {
      id: `belongs:event:${rawId}:${event.workId ?? ''}`,
      from: node.id,
      to: nodeId('work', event.workId ?? ''),
      type: 'belongs_to',
    });
  } else if (type === 'theory') {
    const theory = data.theories.find((t) => t.id === rawId);
    pushWork(theory?.workId ?? null, {
      id: `about:${rawId}`,
      from: node.id,
      to: nodeId('work', theory?.workId ?? ''),
      type: 'about',
    });
  }

  out.sort((a, b) =>
    a.node.type === b.node.type
      ? a.node.id.localeCompare(b.node.id)
      : a.node.type.localeCompare(b.node.type),
  );
  return out;
}

// BFS from `seeds` for `depth` hops, then cut to `limit` nodes in
// discovery order and drop edges touching cut nodes. When
// `expandTypes` is given, only neighbours of those types are followed
// (used by the unfiltered graph, which stays on works + characters +
// universes — see the header comment).
function buildGraph(
  data: GraphData,
  seeds: GraphNode[],
  depth: number,
  limit: number,
  expandTypes?: ReadonlySet<GraphNodeType>,
): { nodes: GraphNode[]; edges: GraphEdge[] } {
  const seen = new Map<string, GraphNode>();
  const edgesById = new Map<string, GraphEdge>();
  for (const seed of seeds) seen.set(seed.id, seed);
  let frontier = seeds;
  for (let level = 0; level < depth; level++) {
    const next: GraphNode[] = [];
    for (const node of frontier) {
      for (const { node: neighbour, edge } of neighboursOf(data, node)) {
        if (expandTypes !== undefined && !expandTypes.has(neighbour.type)) {
          continue;
        }
        edgesById.set(edge.id, edge);
        if (!seen.has(neighbour.id)) {
          seen.set(neighbour.id, neighbour);
          next.push(neighbour);
        }
      }
    }
    frontier = next;
    if (frontier.length === 0) break;
  }
  const nodes = [...seen.values()].slice(0, limit);
  const kept = new Set(nodes.map((n) => n.id));
  const edges = [...edgesById.values()]
    .filter((e) => kept.has(e.from) && kept.has(e.to))
    .sort((a, b) => a.id.localeCompare(b.id));
  return { nodes, edges };
}

const graphQuerySchema = z.object({
  workId: z.string().min(1).optional(),
  universeId: z.string().min(1).optional(),
  depth: z.coerce.number().int().min(1).max(2).optional(),
  limit: z.coerce.number().int().min(1).max(300).optional(),
});

export function graphRoutes(app: FastifyInstance): void {
  app.get('/api/graph', async (request, reply) => {
    const parsed = graphQuerySchema.safeParse(request.query);
    if (!parsed.success) {
      sendError(reply, 400, 'VALIDATION_ERROR', formatZodError(parsed.error));
      return;
    }
    const { workId, universeId } = parsed.data;
    const depth = parsed.data.depth ?? 1;
    const limit = parsed.data.limit ?? 100;
    const data = await loadGraphData();

    let seeds: GraphNode[];
    if (workId === undefined && universeId === undefined) {
      // Unfiltered: works + characters + universes only (see header).
      seeds = [
        ...data.works.map((w) => ({
          id: nodeId('work', w.id),
          type: 'work' as const,
          label: w.title,
        })),
        ...data.characters.map((c) => ({
          id: nodeId('character', c.id),
          type: 'character' as const,
          label: c.name,
          ...(c.workId === null ? {} : { workId: c.workId }),
        })),
        ...data.universes.map((u) => ({
          id: nodeId('universe', u.id),
          type: 'universe' as const,
          label: u.name,
        })),
      ];
    } else {
      seeds = [];
      if (workId !== undefined) {
        const work = data.works.find((w) => w.id === workId);
        if (work === undefined) {
          sendError(reply, 404, 'NOT_FOUND', `work ${workId} not found`);
          return;
        }
        seeds.push({ id: nodeId('work', work.id), type: 'work', label: work.title });
      }
      if (universeId !== undefined) {
        const universe = data.universes.find((u) => u.id === universeId);
        if (universe === undefined) {
          sendError(reply, 404, 'NOT_FOUND', `universe ${universeId} not found`);
          return;
        }
        seeds.push({
          id: nodeId('universe', universe.id),
          type: 'universe',
          label: universe.name,
        });
      }
    }

    return buildGraph(
      data,
      seeds,
      depth,
      limit,
      workId === undefined && universeId === undefined
        ? new Set<GraphNodeType>(['work', 'character', 'universe'])
        : // P1-6: jalur berfilter di mode publik ikut menyaring teori —
          // judul teori itu privat, jadi tidak boleh muncul di graf
          // publik (jalur tanpa filter sudah terbatas sejak awal).
          config.pflMode === 'public'
          ? new Set<GraphNodeType>([
              'work',
              'character',
              'universe',
              'location',
              'organization',
              'event',
            ])
          : undefined,
    );
  });

  app.get('/api/graph/character/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const characterRows = await db.select().from(characters).where(eq(characters.id, id)).limit(1);
    const character = characterRows[0];
    if (character === undefined) {
      sendError(reply, 404, 'NOT_FOUND', `character ${id} not found`);
      return;
    }
    const data = await loadGraphData();
    const seed: GraphNode = {
      id: nodeId('character', character.id),
      type: 'character',
      label: character.name,
      ...(character.workId === null ? {} : { workId: character.workId }),
    };
    // Exactly one hop: the character, its relationships (both
    // directions), the counterpart characters, and its work(s).
    // neighboursOf already returns exactly that set for a character
    // (relationships + belongs_to + appears_in + participates_in);
    // events reached via participates_in are part of the one-hop set
    // too, and are kept — they are direct neighbours, not a second hop.
    const neighbours = neighboursOf(data, seed);
    const nodes = [seed, ...neighbours.map((n) => n.node)];
    const edges = neighbours.map((n) => n.edge).sort((a, b) => a.id.localeCompare(b.id));
    // Deduplicate neighbours that share an id (a counterpart reached
    // through two relationships stays one node).
    const uniqueNodes = [...new Map(nodes.map((n) => [n.id, n])).values()];
    const kept = new Set(uniqueNodes.map((n) => n.id));
    return {
      nodes: uniqueNodes,
      edges: edges.filter((e) => kept.has(e.from) && kept.has(e.to)),
    };
  });
}
