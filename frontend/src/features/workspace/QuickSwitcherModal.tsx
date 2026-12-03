import { AtSign, Building2, Hash, Lock, Search } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ChannelSummary, UserPresence } from "../channel/channelApi";
import { getPresenceDotClass } from "./PresenceStatusMenu";
import type { WorkspaceSummary } from "./workspaceApi";

interface QuickSwitcherModalProps {
  open: boolean;
  onClose: () => void;
  workspaces: WorkspaceSummary[];
  activeWorkspaceId: string | null;
  channels: ChannelSummary[];
  presences: Map<string, UserPresence>;
  onSelectChannel: (channel: ChannelSummary) => void;
  onSelectWorkspace: (workspaceId: string) => void;
}

type QuickItem =
  | { kind: "channel"; id: string; label: string; sublabel: string; channel: ChannelSummary }
  | { kind: "workspace"; id: string; label: string; sublabel: string; workspace: WorkspaceSummary };

function normalizeSearch(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

export function QuickSwitcherModal({
  open,
  onClose,
  workspaces,
  activeWorkspaceId,
  channels,
  presences,
  onSelectChannel,
  onSelectWorkspace,
}: QuickSwitcherModalProps) {
  const [query, setQuery] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [open]);

  const items = useMemo<QuickItem[]>(() => {
    const q = normalizeSearch(query.trim());
    const result: QuickItem[] = [];

    for (const ch of channels) {
      if (!ch.joined && ch.kind !== "PUBLIC") continue;
      const label = ch.kind === "DM" ? ch.dmPeer?.displayName ?? "DM" : ch.name ?? "";
      const sublabel =
        ch.kind === "DM"
          ? ch.dmPeer?.email ?? "Tin nhắn trực tiếp"
          : [ch.category, ch.topic, !ch.joined ? "Chưa tham gia" : null].filter(Boolean).join(" · ");
      const haystack = normalizeSearch(`${label} ${sublabel}`);
      if (!q || haystack.includes(q)) {
        result.push({ kind: "channel", id: `ch:${ch.id}`, label, sublabel, channel: ch });
      }
    }

    for (const ws of workspaces) {
      if (ws.id === activeWorkspaceId && !q) continue;
      const haystack = normalizeSearch(`${ws.name} ${ws.slug}`);
      if (!q || haystack.includes(q)) {
        result.push({
          kind: "workspace",
          id: `ws:${ws.id}`,
          label: ws.name,
          sublabel: `Workspace · /${ws.slug}`,
          workspace: ws,
        });
      }
    }

    return result.slice(0, 20);
  }, [channels, workspaces, activeWorkspaceId, query]);

  if (!open) return null;

  const safeIdx = items.length === 0 ? 0 : Math.min(activeIdx, items.length - 1);

  function activate(item: QuickItem) {
    if (item.kind === "channel") {
      onSelectChannel(item.channel);
    } else {
      onSelectWorkspace(item.workspace.id);
    }
    setQuery("");
    setActiveIdx(0);
    onClose();
  }

  function handleClose() {
    setQuery("");
    setActiveIdx(0);
    onClose();
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 px-4 pt-[12vh]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Chuyển nhanh kênh và workspace"
        className="cw-card w-full max-w-lg overflow-hidden"
      >
        <div className="flex items-center gap-2.5 border-b border-[var(--color-border-default)] px-3.5 py-3">
          <Search size={16} className="shrink-0 text-[var(--color-text-muted)]" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIdx(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                handleClose();
              } else if (e.key === "ArrowDown") {
                e.preventDefault();
                setActiveIdx((i) => (items.length > 0 ? (i + 1) % items.length : 0));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActiveIdx((i) => (items.length > 0 ? (i - 1 + items.length) % items.length : 0));
              } else if (e.key === "Enter" && items[safeIdx]) {
                e.preventDefault();
                activate(items[safeIdx]);
              }
            }}
            placeholder="Chuyển nhanh tới kênh, DM hoặc workspace..."
            className="w-full bg-transparent text-[14px] text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] focus:outline-none"
          />
          <kbd className="rounded-[4px] border border-[var(--color-border-default)] bg-[var(--color-neutral-50)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--color-text-muted)]">
            ESC
          </kbd>
        </div>

        <ul className="max-h-80 overflow-y-auto p-1.5">
          {items.length === 0 ? (
            <li className="px-3 py-8 text-center text-[13px] text-[var(--color-text-muted)]">
              Không tìm thấy kênh hoặc workspace phù hợp
            </li>
          ) : (
            items.map((item, idx) => {
              const selected = idx === safeIdx;
              const dmPeerId = item.kind === "channel" ? item.channel.dmPeer?.userId : undefined;
              const dmPresence = dmPeerId ? presences.get(dmPeerId) : undefined;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onMouseEnter={() => setActiveIdx(idx)}
                    onClick={() => activate(item)}
                    className={`flex w-full cursor-pointer items-center justify-between gap-2.5 rounded-[8px] px-3 py-2 text-left transition ${
                      selected
                        ? "bg-[var(--color-brand-soft)] text-[var(--color-brand-soft-fg)]"
                        : "text-[var(--color-text-primary)] hover:bg-[var(--color-neutral-100)]"
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      {item.kind === "workspace" ? (
                        <Building2 size={15} className="shrink-0 opacity-75" />
                      ) : item.channel.kind === "DM" ? (
                        <span className="relative flex shrink-0 items-center">
                          <AtSign size={15} className="opacity-75" />
                          <span
                            className={`absolute -right-1 -bottom-0.5 h-2 w-2 rounded-full ring-1 ring-[var(--color-bg-surface)] ${getPresenceDotClass(
                              dmPresence?.status ?? "OFFLINE",
                            )}`}
                          />
                        </span>
                      ) : item.channel.kind === "PRIVATE" ? (
                        <Lock size={15} className="shrink-0 opacity-75" />
                      ) : (
                        <Hash size={15} className="shrink-0 opacity-75" />
                      )}

                      <div className="min-w-0">
                        <div className="truncate text-[13.5px] font-semibold">{item.label}</div>
                        {item.sublabel && (
                          <div className="truncate text-[11.5px] opacity-75">{item.sublabel}</div>
                        )}
                      </div>
                    </div>

                    {item.kind === "channel" && item.channel.unreadCount > 0 && (
                      <span className="cw-badge cw-badge-brand !px-1.5 !text-[11px]">
                        {item.channel.unreadCount}
                      </span>
                    )}
                  </button>
                </li>
              );
            })
          )}
        </ul>

        <div className="flex items-center justify-between border-t border-[var(--color-border-subtle)] bg-[var(--color-neutral-50)] px-3.5 py-2 text-[11px] text-[var(--color-text-muted)]">
          <span>↑↓ di chuyển · Enter để mở</span>
          <span>Ctrl / Cmd + K</span>
        </div>
      </div>
    </div>
  );
}
