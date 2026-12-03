import { useQuery } from "@tanstack/react-query";
import { ExternalLink } from "lucide-react";
import { useState } from "react";
import { fetchLinkPreview } from "./messageApi";

export function LinkPreviewCard({ url }: { url: string }) {
  const [imageHidden, setImageHidden] = useState(false);

  const previewQuery = useQuery({
    queryKey: ["link-preview", url],
    queryFn: () => fetchLinkPreview(url),
    staleTime: 1000 * 60 * 30,
    retry: false,
  });

  const data = previewQuery.data;
  if (!data || (!data.title && !data.description)) {
    return null;
  }

  return (
    <a
      href={data.url}
      target="_blank"
      rel="noopener noreferrer"
      className="mt-2 flex max-w-md overflow-hidden rounded-[8px] border border-[var(--color-border-default)] border-l-[3px] border-l-[var(--color-action-primary)] bg-[var(--color-bg-surface)] transition hover:border-[var(--color-border-focus)]"
    >
      <div className="min-w-0 flex-1 px-3 py-2">
        {data.siteName && (
          <div className="flex items-center gap-1 text-[11px] font-medium text-[var(--color-text-muted)]">
            <span className="truncate">{data.siteName}</span>
            <ExternalLink size={10} className="shrink-0 opacity-70" />
          </div>
        )}
        {data.title && (
          <div className="mt-0.5 line-clamp-2 text-[13px] font-semibold text-[var(--color-action-primary)]">
            {data.title}
          </div>
        )}
        {data.description && (
          <p className="mt-0.5 line-clamp-2 text-[12px] leading-snug text-[var(--color-text-secondary)]">
            {data.description}
          </p>
        )}
      </div>
      {data.imageUrl && !imageHidden && (
        <img
          src={data.imageUrl}
          alt=""
          loading="lazy"
          onError={() => setImageHidden(true)}
          className="h-20 w-24 shrink-0 border-l border-[var(--color-border-subtle)] object-cover"
        />
      )}
    </a>
  );
}
