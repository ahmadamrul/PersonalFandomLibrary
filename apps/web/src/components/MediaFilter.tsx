import { cn } from '../lib/utils';
import type { MediaFilterOption } from '../lib/mediaFilter';

/** Chip filter media bersama Ranking + List Saya + Wiki + Karakter. */
export default function MediaFilter({
  options,
  value,
  onChange,
}: {
  options: MediaFilterOption[];
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label="Filter media">
      {options.map((option) => (
        <button
          key={option.value || 'semua'}
          type="button"
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
          className={cn(
            'min-h-11 rounded-full border px-4 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent',
            value === option.value
              ? 'border-accent bg-accent text-white'
              : 'border-[rgb(var(--color-border))] text-[rgb(var(--color-text-muted))] hover:bg-muted hover:text-current',
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
