import { describe, expect, it } from 'vitest';
import { resolvePortraitSrc } from '../lib/covers';
import type { CastPreview } from '../lib/cast';

/**
 * Client cast (v1.7.0) — tes murni, tanpa network:
 * - resolvePortraitSrc: path lokal "portraits/..." -> /api/portraits/...;
 *   URL http(s) (hanya preview) dipakai langsung; null -> null.
 * - Bentuk preview (kontrak API): field yang dipakai CastFetchPanel
 *   ada semua; foto preview adalah URL sumber (belum file lokal).
 */
describe('resolvePortraitSrc', () => {
  it('path lokal portraits/ disajikan lewat /api/portraits/', () => {
    expect(resolvePortraitSrc('portraits/yang-chaoyue-abc123.jpg')).toBe(
      '/api/portraits/yang-chaoyue-abc123.jpg',
    );
  });

  it('URL eksternal (preview) dipakai langsung', () => {
    expect(resolvePortraitSrc('https://i.mydramalist.com/abc123_5s.jpg')).toBe(
      'https://i.mydramalist.com/abc123_5s.jpg',
    );
  });

  it('null / kosong -> null', () => {
    expect(resolvePortraitSrc(null)).toBeNull();
    expect(resolvePortraitSrc(undefined)).toBeNull();
    expect(resolvePortraitSrc('')).toBeNull();
  });
});

describe('CastPreview (kontrak preview)', () => {
  it('preview membawa sumber, judul cocok, dan anggota dengan foto preview', () => {
    const preview: CastPreview = {
      source: 'mydramalist',
      dramaTitle: 'Sunshine through the Rain',
      dramaUrl: 'https://mydramalist.com/760711-solar-rain-today',
      matchedVia: 'search',
      members: [
        {
          sourcePersonId: 20399,
          personUrl: 'https://mydramalist.com/people/20399-yang-chao-yue',
          name: 'Yang Chaoyue',
          character: 'Zheng Yu',
          role: 'main',
          order: 0,
          photoUrl: 'https://i.mydramalist.com/abc123_5s.jpg',
        },
        {
          sourcePersonId: 9921,
          personUrl: 'https://mydramalist.com/people/9921-zhang-han',
          name: 'Zhang Han',
          character: 'Cheng Xiu Lin [Professor]',
          role: 'guest',
          order: 3,
          photoUrl: null,
        },
      ],
    };
    expect(preview.members).toHaveLength(2);
    expect(preview.members[0]?.role).toBe('main');
    // Foto preview masih URL sumber — file lokal baru ada setelah confirm.
    expect(preview.members[0]?.photoUrl).toContain('i.mydramalist.com');
    expect(preview.members[1]?.photoUrl).toBeNull();
  });
});
