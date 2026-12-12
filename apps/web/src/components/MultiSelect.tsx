import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Plus, X } from 'lucide-react';
import { canonicalOptionName, optionKey, optionLabel } from '../lib/genreTagOptions';

/**
 * Dropdown multi-select checkbox (v1.8.1) untuk genre/tag form karya
 * (dan tag catatan): klik membuka daftar checkbox, bisa pilih
 * beberapa, yang terpilih tampil sebagai chip yang bisa dihapus
 * satu-satu, ada pencarian di dalam dropdown, dan opsi eksplisit
 * "Tambah baru" untuk nama yang belum ada di daftar.
 *
 * Aksesibilitas: tombol pemicu aria-haspopup/aria-expanded, daftar
 * role=listbox aria-multiselectable dengan role=option aria-selected,
 * checkbox asli di tiap baris (keyboard: Tab + Space), Esc menutup
 * dan mengembalikan fokus, klik di luar menutup.
 */
export default function MultiSelect({
  label,
  value,
  options,
  onChange,
  placeholder,
}: {
  label: string;
  value: string[];
  options: string[];
  onChange: (next: string[]) => void;
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listId = useId();

  const selectedKeys = useMemo(() => new Set(value.map(optionKey)), [value]);
  const filtered = useMemo(() => {
    const q = optionKey(query);
    if (!q) return options;
    return options.filter((option) => optionKey(option).includes(q));
  }, [options, query]);
  const queryTrimmed = query.trim();
  const canAddNew =
    queryTrimmed !== '' &&
    !options.some((option) => optionKey(option) === optionKey(queryTrimmed)) &&
    !selectedKeys.has(optionKey(queryTrimmed));

  useEffect(() => {
    if (!open) return;
    searchRef.current?.focus();
    function onPointerDown(event: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [open]);

  function toggle(option: string) {
    if (selectedKeys.has(optionKey(option))) {
      onChange(value.filter((item) => optionKey(item) !== optionKey(option)));
    } else {
      onChange([...value, canonicalOptionName(option, options)]);
    }
  }

  function addNew() {
    if (!canAddNew) return;
    onChange([...value, canonicalOptionName(queryTrimmed, options)]);
    setQuery('');
  }

  function closeAndRefocus() {
    setOpen(false);
    buttonRef.current?.focus();
  }

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-label={label}
        onClick={() => setOpen((current) => !current)}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && open) closeAndRefocus();
        }}
        className="flex w-full items-center justify-between gap-2 rounded-md border border-[rgb(var(--color-border))] bg-surface px-3 py-2 text-left text-sm outline-none focus:ring-2 focus:ring-accent"
      >
        <span className={value.length === 0 ? 'text-[rgb(var(--color-text-muted))]' : ''}>
          {value.length === 0
            ? (placeholder ?? `Pilih ${label.toLowerCase()}`)
            : `${value.length} ${label.toLowerCase()} terpilih`}
        </span>
        <ChevronDown className="h-4 w-4 shrink-0" aria-hidden="true" />
      </button>

      {value.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-1.5" aria-label={`${label} terpilih`}>
          {value.map((item) => (
            <li
              key={optionKey(item)}
              className="flex items-center gap-1 rounded-full bg-muted py-1 pl-2.5 pr-1 text-xs font-medium"
            >
              {optionLabel(item)}
              <button
                type="button"
                aria-label={`Hapus ${optionLabel(item)}`}
                onClick={() =>
                  onChange(value.filter((candidate) => optionKey(candidate) !== optionKey(item)))
                }
                className="rounded-full p-0.5 outline-none hover:bg-surface focus:ring-2 focus:ring-accent"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}

      {open && (
        <div className="absolute left-0 right-0 top-full z-20 mt-1 rounded-md border border-[rgb(var(--color-border))] bg-surface shadow-lg">
          <div className="border-b border-[rgb(var(--color-border))] p-2">
            <input
              ref={searchRef}
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') closeAndRefocus();
                if (event.key === 'Enter') {
                  event.preventDefault();
                  if (canAddNew) addNew();
                }
              }}
              placeholder={`Cari ${label.toLowerCase()}…`}
              aria-label={`Cari ${label.toLowerCase()}`}
              className="w-full rounded-md border border-[rgb(var(--color-border))] bg-surface px-3 py-2 text-sm outline-none placeholder:text-[rgb(var(--color-text-muted))] focus:ring-2 focus:ring-accent"
            />
          </div>
          <ul
            id={listId}
            role="listbox"
            aria-multiselectable="true"
            aria-label={label}
            className="max-h-64 overflow-y-auto p-1"
          >
            {filtered.map((option) => {
              const checked = selectedKeys.has(optionKey(option));
              return (
                <li key={optionKey(option)} role="option" aria-selected={checked}>
                  <label className="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-muted">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggle(option)}
                      className="h-4 w-4 accent-indigo-600"
                    />
                    <span className="flex-1">{optionLabel(option)}</span>
                    {checked && <Check className="h-4 w-4 text-accent" aria-hidden="true" />}
                  </label>
                </li>
              );
            })}
            {filtered.length === 0 && !canAddNew && (
              <li className="px-2 py-2 text-sm text-[rgb(var(--color-text-muted))]">
                Tidak ada yang cocok.
              </li>
            )}
          </ul>
          {canAddNew && (
            <div className="border-t border-[rgb(var(--color-border))] p-1">
              <button
                type="button"
                onClick={addNew}
                className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm font-medium outline-none hover:bg-muted focus:ring-2 focus:ring-accent"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Tambah baru: {optionLabel(queryTrimmed)}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
