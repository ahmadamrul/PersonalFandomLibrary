import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, FolderOpen } from "lucide-react";
import { getCollection, listCollections } from "../lib/works";
import { Button, Card, EmptyState, PageHeader, Spinner } from "../components/ui";

function formatLabel(value: string): string {
  return value.replaceAll("_", " ");
}

function CollectionList() {
  const { data, isPending, isError, error, refetch } = useQuery({
    queryKey: ["collections"],
    queryFn: listCollections,
  });

  if (isPending) {
    return (
      <div className="flex items-center justify-center py-16">
        <Spinner className="h-8 w-8" />
      </div>
    );
  }

  if (isError) {
    return (
      <EmptyState
        title="Gagal memuat koleksi"
        description={error instanceof Error ? error.message : "Terjadi kesalahan."}
        action={<Button onClick={() => void refetch()}>Coba lagi</Button>}
      />
    );
  }

  if (data.length === 0) {
    return (
      <EmptyState
        icon={<FolderOpen className="h-8 w-8" />}
        title="Belum ada koleksi"
        description="Buat koleksi untuk mengelompokkan judul favorit kamu."
      />
    );
  }

  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {data.map((collection) => (
        <Link key={collection.id} to={`/collections/${collection.id}`}>
          <Card className="h-full transition-shadow hover:shadow-md">
            <p className="font-medium">{collection.name}</p>
            {collection.description && (
              <p className="mt-1 line-clamp-2 text-sm text-[rgb(var(--color-text-muted))]">
                {collection.description}
              </p>
            )}
            <p className="mt-3 text-sm text-[rgb(var(--color-text-muted))]">
              {collection.itemCount ?? collection.workIds?.length ?? 0} item
            </p>
          </Card>
        </Link>
      ))}
    </div>
  );
}

function CollectionDetail({ id }: { id: string }) {
  const { data, isPending, isError, error } = useQuery({
    queryKey: ["collection", id],
    queryFn: () => getCollection(id),
  });

  if (isPending) {
    return (
      <div className="flex items-center justify-center py-16">
        <Spinner className="h-8 w-8" />
      </div>
    );
  }

  if (isError || !data) {
    return (
      <EmptyState
        title="Koleksi tidak ditemukan"
        description={
          error instanceof Error ? error.message : "Koleksi ini mungkin sudah dihapus."
        }
        action={
          <Link to="/collections">
            <Button>Kembali ke Koleksi</Button>
          </Link>
        }
      />
    );
  }

  const items = data.items ?? [];

  return (
    <div>
      <PageHeader
        title={data.name}
        description={data.description ?? undefined}
        actions={
          <Link to="/collections">
            <Button variant="ghost">
              <ArrowLeft className="h-4 w-4" /> Semua Koleksi
            </Button>
          </Link>
        }
      />

      {items.length === 0 ? (
        <EmptyState
          icon={<FolderOpen className="h-8 w-8" />}
          title="Koleksi ini masih kosong"
          description="Belum ada karya di dalam koleksi ini."
        />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((item) => (
            <Link key={item.id} to={`/library/${item.id}`}>
              <Card className="h-full transition-shadow hover:shadow-md">
                <p className="font-medium">{item.title}</p>
                <p className="mt-1 text-sm capitalize text-[rgb(var(--color-text-muted))]">
                  {formatLabel(item.mediaType)}
                </p>
              </Card>
            </Link>
          ))}
        </div>
      )}

      <p className="mt-4 text-sm text-[rgb(var(--color-text-muted))]">
        {items.length} item
        {typeof data.itemCount === "number" && data.itemCount !== items.length
          ? ` dari ${data.itemCount} total`
          : ""}
      </p>
    </div>
  );
}

export default function Collections() {
  const { id } = useParams<{ id: string }>();

  if (id) {
    return <CollectionDetail id={id} />;
  }

  return (
    <div>
      <PageHeader
        title="Collections"
        description="Kumpulan judul yang kamu kurasi sendiri."
      />
      <CollectionList />
    </div>
  );
}
