import { Library as LibraryIcon } from "lucide-react";
import { EmptyState, PageHeader } from "../components/ui";

export default function Library() {
  return (
    <div>
      <PageHeader
        title="Library"
        description="Semua judul yang kamu koleksi — novel, manga, anime, dan lainnya."
      />
      <EmptyState
        icon={<LibraryIcon className="h-8 w-8" />}
        title="Belum ada judul di library"
        description="Data asli dari API akan tampil di sini mulai Phase 2."
      />
    </div>
  );
}
