import { Button } from "./ui";

interface PaginationProps {
  page: number;
  totalPages: number;
  total: number;
  label: string;
  onPageChange: (page: number) => void;
}

export default function Pagination({
  page,
  totalPages,
  total,
  label,
  onPageChange,
}: PaginationProps) {
  return (
    <div className="mt-6 flex items-center justify-between gap-4">
      <p className="text-sm text-[rgb(var(--color-text-muted))]">
        Halaman {page} dari {totalPages} · {total} {label}
      </p>
      <div className="flex gap-2">
        <Button
          variant="ghost"
          disabled={page <= 1}
          onClick={() => onPageChange(Math.max(1, page - 1))}
        >
          Sebelumnya
        </Button>
        <Button
          variant="ghost"
          disabled={page >= totalPages}
          onClick={() => onPageChange(Math.min(totalPages, page + 1))}
        >
          Berikutnya
        </Button>
      </div>
    </div>
  );
}
