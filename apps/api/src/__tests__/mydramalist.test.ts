import { describe, expect, it } from 'vitest';
import {
  fetchMdlCast,
  fetchMdlPerson,
  MdlError,
  parseMdlCastPage,
  parseMdlPersonCredits,
  parseMdlPersonPage,
  parseMdlSearchResults,
  pickMdlTitleMatch,
  searchMdlTitles,
} from '../lib/mydramalist.js';

// MyDramaList parser tests (v1.7.0) — fixtures are small HTML
// fragments shaped like the real MDL pages (verified by browser
// crawl, 10 Dec 2026); no test hits the live internet.

const CAST_HTML = `
<html><body>
<h2>Full Cast &amp; Crew</h2>
<h3>Main Role</h3>
<div class="cast-entry">
  <img src="https://i.mydramalist.com/abc123_5s.jpg" alt="Yang Chaoyue">
  <a href="/people/20399-yang-chao-yue">Yang Chaoyue</a>
  <div>Zheng Yu</div>
  <div>Main Role</div>
</div>
<div class="cast-entry">
  <img src="https://i.mydramalist.com/def456_5s.jpg" alt="Dong Sicheng">
  <a href="/people/15780-dong-sicheng">Dong Sicheng</a>
  <div>Chen Yanzhou</div>
  <div>Main Role</div>
</div>
<h3>Support Role</h3>
<div class="cast-entry">
  <img src="https://i.mydramalist.com/ghi789_5s.jpg" alt="Liu Jia Xi">
  <a href="/people/44112-liu-jia-xi">Liu Jia Xi</a>
  <div>Gao Xing [Yan Zhou's cousin]</div>
  <div>Support Role</div>
</div>
<h3>Guest Role</h3>
<div class="cast-entry">
  <img src="https://i.mydramalist.com/jkl012_5s.jpg" alt="Zhang Han">
  <a href="/people/9921-zhang-han">Zhang Han</a>
  <div>Cheng Xiu Lin [Professor] (Ep. 1-2)</div>
  <div>Guest Role</div>
</div>
<h3>Director</h3>
<div class="crew-entry">
  <img src="https://i.mydramalist.com/crew_5s.jpg" alt="Some Director">
  <a href="/people/555-some-director">Some Director</a>
  <div>Director</div>
</div>
</body></html>
`;

const PERSON_HTML = `
<html><head>
<meta property="og:title" content="Yang Chaoyue - MyDramaList">
<meta property="og:url" content="https://mydramalist.com/people/20399-yang-chao-yue">
<meta property="og:image" content="https://i.mydramalist.com/zvvgBO_5c.jpg">
<meta name="description" content="Yang Chaoyue is a Chinese singer and actress.">
</head><body>
<table>
<tr><th>Year</th><th>Title</th><th>#</th><th>Role</th><th>Rating</th></tr>
<tr>
  <td>2026</td>
  <td><a href="/760711-solar-rain-today">Sunshine through the Rain</a><br>Chinese Drama 2026 24 eps</td>
  <td>24</td>
  <td>Zheng Yu (Main Role)</td>
  <td>9.1</td>
</tr>
<tr>
  <td>2025</td>
  <td><a href="/722171-first-frost">The First Frost</a><br>Chinese Drama 2025 32 eps</td>
  <td>32</td>
  <td>Wen Yifan (Guest Role)</td>
  <td>8.8</td>
</tr>
<tr>
  <td>2025</td>
  <td><a href="/12345-some-variety">Some Variety</a><br>Chinese TV Show 2025</td>
  <td>12</td>
  <td>Regular Member</td>
  <td>7.0</td>
</tr>
<tr>
  <td>2024</td>
  <td><a href="/99999-some-film">Some Film</a><br>Chinese Movie 2024</td>
  <td></td>
  <td>Lead (Main Role)</td>
  <td>8.0</td>
</tr>
</table>
</body></html>
`;

const SEARCH_HTML = `
<html><body>
<div class="search-results">
  <a href="/760711-solar-rain-today"><img src="https://i.mydramalist.com/x_4s.jpg">Sunshine through the Rain</a>
  <a href="/760711-solar-rain-today">Sunshine through the Rain</a>
  <a href="/722171-first-frost">The First Frost</a>
  <a href="/people/20399-yang-chao-yue">Yang Chaoyue</a>
  <a href="/760711-solar-rain-today/cast">Full Cast</a>
</div>
</body></html>
`;

function stubFetch(handler: (url: string) => Response): typeof fetch {
  return (async (input: unknown) => handler(String(input))) as typeof fetch;
}

describe('parseMdlSearchResults', () => {
  it('finds drama links, dedupes repeats, ignores people + subpaths', () => {
    const results = parseMdlSearchResults(SEARCH_HTML);
    expect(results).toEqual([
      {
        mdlId: 760711,
        slug: 'solar-rain-today',
        title: 'Sunshine through the Rain',
        url: 'https://mydramalist.com/760711-solar-rain-today',
      },
      {
        mdlId: 722171,
        slug: 'first-frost',
        title: 'The First Frost',
        url: 'https://mydramalist.com/722171-first-frost',
      },
    ]);
  });

  it('pickMdlTitleMatch needs a strong match (ambang 85)', () => {
    const results = parseMdlSearchResults(SEARCH_HTML);
    expect(pickMdlTitleMatch('Sunshine Through the Rain', results)?.mdlId).toBe(760711);
    expect(pickMdlTitleMatch('The First Frost', results)?.mdlId).toBe(722171);
    expect(pickMdlTitleMatch('Something Completely Different', results)).toBeNull();
  });
});

describe('parseMdlCastPage', () => {
  it('parses main/support/guest, character lines, photos; stops at crew', () => {
    const members = parseMdlCastPage(CAST_HTML);
    expect(members).toHaveLength(4);
    expect(members[0]).toMatchObject({
      mdlPersonId: 20399,
      personSlug: 'yang-chao-yue',
      personUrl: 'https://mydramalist.com/people/20399-yang-chao-yue',
      name: 'Yang Chaoyue',
      character: 'Zheng Yu',
      role: 'main',
      order: 0,
      photoUrl: 'https://i.mydramalist.com/abc123_5s.jpg',
    });
    expect(members[1]).toMatchObject({
      name: 'Dong Sicheng',
      character: 'Chen Yanzhou',
      role: 'main',
      order: 1,
    });
    expect(members[2]).toMatchObject({
      name: 'Liu Jia Xi',
      character: "Gao Xing [Yan Zhou's cousin]",
      role: 'support',
      order: 2,
    });
    // Episode marker is stripped from the character name.
    expect(members[3]).toMatchObject({
      name: 'Zhang Han',
      character: 'Cheng Xiu Lin [Professor]',
      role: 'guest',
      order: 3,
    });
    // The director after the crew heading is NOT a cast member.
    expect(members.map((m) => m.name)).not.toContain('Some Director');
  });

  it('throws PARSE_ERROR when no cast member is found', () => {
    expect(() => parseMdlCastPage('<html><body>nothing here</body></html>')).toThrow(
      expect.objectContaining({ code: 'PARSE_ERROR' }),
    );
  });
});

describe('parseMdlPersonPage / parseMdlPersonCredits', () => {
  it('parses name, photo, biography, filmography; skips TV Show rows', () => {
    const detail = parseMdlPersonPage(PERSON_HTML);
    expect(detail).toMatchObject({
      mdlPersonId: 20399,
      name: 'Yang Chaoyue',
      biography: 'Yang Chaoyue is a Chinese singer and actress.',
      photoUrl: 'https://i.mydramalist.com/zvvgBO_5c.jpg',
    });
    expect(detail.credits).toEqual([
      {
        mdlShowId: 760711,
        title: 'Sunshine through the Rain',
        mediaKind: 'tv',
        character: 'Zheng Yu',
        year: 2026,
      },
      {
        mdlShowId: 722171,
        title: 'The First Frost',
        mediaKind: 'tv',
        character: 'Wen Yifan',
        year: 2025,
      },
      {
        mdlShowId: 99999,
        title: 'Some Film',
        mediaKind: 'movie',
        character: 'Lead',
        year: 2024,
      },
    ]);
    // The variety (TV Show) row is skipped, not a credit.
    expect(detail.credits.map((c) => c.title)).not.toContain('Some Variety');
  });

  it('parseMdlPersonCredits alone caps at 20', () => {
    const rows = Array.from({ length: 25 }, (_, i) => {
      const year = 2026 - i;
      return `<tr><td>${year}</td><td><a href="/${1000 + i}-show-${i}">Show ${i}</a></td><td>1</td><td>Role ${i} (Main Role)</td><td>8.0</td></tr>`;
    }).join('');
    const credits = parseMdlPersonCredits(`<table>${rows}</table>`);
    expect(credits).toHaveLength(20);
  });

  it('throws PARSE_ERROR when the person page has no name', () => {
    expect(() => parseMdlPersonPage('<html><body></body></html>')).toThrow(
      expect.objectContaining({ code: 'PARSE_ERROR' }),
    );
  });
});

describe('fetchMdl* error handling (stubbed fetch)', () => {
  it('HTTP 403 -> BLOCKED (Cloudflare)', async () => {
    const fetchImpl = stubFetch(() => new Response('Forbidden', { status: 403 }));
    await expect(searchMdlTitles('Sunshine', fetchImpl)).rejects.toMatchObject({
      code: 'BLOCKED',
    });
    await expect(
      fetchMdlCast('https://mydramalist.com/760711-solar-rain-today', fetchImpl),
    ).rejects.toMatchObject({
      code: 'BLOCKED',
    });
  });

  it('a Cloudflare challenge in a 200 body -> BLOCKED', async () => {
    const fetchImpl = stubFetch(
      () =>
        new Response('<html><body>Just a moment...</body></html>', {
          status: 200,
          headers: { 'content-type': 'text/html' },
        }),
    );
    await expect(searchMdlTitles('Sunshine', fetchImpl)).rejects.toMatchObject({
      code: 'BLOCKED',
    });
  });

  it('HTTP 404 -> NOT_FOUND', async () => {
    const fetchImpl = stubFetch(() => new Response('nope', { status: 404 }));
    await expect(
      fetchMdlPerson('https://mydramalist.com/people/99999-nobody', fetchImpl),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    // MdlError carries its code; the class itself is exported for callers.
    await expect(
      fetchMdlPerson('https://mydramalist.com/people/99999-nobody', fetchImpl),
    ).rejects.toBeInstanceOf(MdlError);
  });

  it('a 200 cast page parses through the fetch path', async () => {
    const fetchImpl = stubFetch((url) => {
      expect(url).toBe('https://mydramalist.com/760711-solar-rain-today/cast');
      return new Response(CAST_HTML, {
        status: 200,
        headers: { 'content-type': 'text/html' },
      });
    });
    const members = await fetchMdlCast(
      'https://mydramalist.com/760711-solar-rain-today',
      fetchImpl,
    );
    expect(members).toHaveLength(4);
    expect(members[0]?.name).toBe('Yang Chaoyue');
  });
});
