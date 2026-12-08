import { Clock } from "lucide-react";
import { EmptyState, PageHeader } from "../components/ui";

interface PlaceholderProps {
  title: string;
  description?: string;
}

export default function Placeholder({ title, description }: PlaceholderProps) {
  return (
    <div>
      <PageHeader title={title} description={description} />
      <EmptyState
        icon={<Clock className="h-8 w-8" />}
        title="Modul ini hadir di fase berikutnya"
        description="Fase 1 hanya menyiapkan fondasi. Modul ini akan dibangun di fase berikutnya."
      />
    </div>
  );
}
