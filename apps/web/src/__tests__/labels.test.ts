import { describe, expect, it } from 'vitest';
import {
  formatLabel,
  formatMediaTypeLabel,
  formatWorkStatusLabel,
} from '../lib/labels';

// Helper label bersama (v1.8.0) — pengganti semua formatLabel lokal
// dan replaceAll('_', ' ') inline. Inti regresinya: nilai
// null/undefined/kosong tidak boleh melempar error.
describe('formatLabel', () => {
  it('underscore jadi spasi', () => {
    expect(formatLabel('light_novel')).toBe('light novel');
    expect(formatLabel('on_hold')).toBe('on hold');
    expect(formatLabel('drama')).toBe('drama');
  });

  it('null/undefined/kosong jadi fallback, tidak crash', () => {
    expect(formatLabel(undefined)).toBe('—');
    expect(formatLabel(null)).toBe('—');
    expect(formatLabel('')).toBe('—');
    expect(formatLabel('   ')).toBe('—');
    expect(formatLabel(undefined, 'Tanpa tipe')).toBe('Tanpa tipe');
    expect(formatLabel(null, '')).toBe('');
  });
});

describe('formatMediaTypeLabel', () => {
  it('label Bahasa Indonesia untuk tipe yang dikenal', () => {
    expect(formatMediaTypeLabel('movie')).toBe('Film');
    expect(formatMediaTypeLabel('light_novel')).toBe('Light Novel');
    expect(formatMediaTypeLabel('drama')).toBe('Drama');
    expect(formatMediaTypeLabel('other')).toBe('Lainnya');
  });

  it('tipe tak dikenal jatuh ke formatLabel, kosong ke fallback', () => {
    expect(formatMediaTypeLabel('web_series')).toBe('web series');
    expect(formatMediaTypeLabel(undefined)).toBe('—');
    expect(formatMediaTypeLabel(null)).toBe('—');
  });
});

describe('formatWorkStatusLabel', () => {
  it('label Bahasa Indonesia untuk status yang dikenal', () => {
    expect(formatWorkStatusLabel('planned')).toBe('Rencana');
    expect(formatWorkStatusLabel('watching')).toBe('Lagi Ditonton');
    expect(formatWorkStatusLabel('reading')).toBe('Lagi Dibaca');
    expect(formatWorkStatusLabel('completed')).toBe('Selesai');
    expect(formatWorkStatusLabel('on_hold')).toBe('Ditahan');
    expect(formatWorkStatusLabel('dropped')).toBe('Di-drop');
  });

  it('status bebas diteruskan, kosong ke fallback', () => {
    expect(formatWorkStatusLabel('Hidup')).toBe('Hidup');
    expect(formatWorkStatusLabel(undefined)).toBe('—');
    expect(formatWorkStatusLabel(null, '')).toBe('');
  });
});
