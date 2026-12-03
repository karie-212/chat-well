import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  AtSign,
  BellOff,
  ChevronDown,
  ChevronRight,
  Hash,
  Lock,
  PenLine,
  Plus,
  Search,
  Settings,
  X,
} from "lucide-react";
import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { getApiErrorMessage } from "../../shared/api/httpClient";
import { Select } from "../../shared/ui/Select";
import { useToast } from "../../shared/ui/Toast";
import { useDraftChannelIds } from "../chat/draftStorage";
import { getPresenceDotClass, getPresenceLabel } from "../workspace/PresenceStatusMenu";
import type { MemberSummary } from "../workspace/workspaceApi";
import {
  createChannel,
  joinChannel,
  openDm,
  type ChannelSummary,
  type UserPresence,
} from "./channelApi";

interface ChannelSidebarProps {
  workspaceId: string;
  workspaceName: string;
  currentUserId: string;
  channels: ChannelSummary[];
  members: MemberSummary[];
  presences: Map<string, UserPresence>;
  activeChannelId: string | null;
  onSelectChannel: (channelId: string | null) => void;
  onOpenQuickSwitcher: () => void;
  footer?: ReactNode;
}

const UNCATEGORIZED_KEY = "__uncategorized__";

export function ChannelSidebar({
  workspaceId,
  workspaceName,
  currentUserId,
  channels,
  members,
  presences,
  activeChannelId,
  onSelectChannel,
  onOpenQuickSwitcher,
  footer,
}: ChannelSidebarProps) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const draftChannelIds = useDraftChannelIds();

  const [showCreateForm, setShowCreateForm] = useState(false);
  const [name, setName] = useState("");
  const [category, setCategory] = useState("");
  const [topic, setTopic] = useState("");
  const [kind, setKind] = useState<"PUBLIC" | "PRIVATE">("PUBLIC");
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(() => new Set());

  const createMutation = useMutation({
    mutationFn: () =>
      createChannel(workspaceId, {
        name: name.trim(),
        kind,
        category: category.trim() || undefined,
        topic: topic.trim() || undefined,
      }),
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ["channels", workspaceId] });
      setName("");
      setCategory("");
      setTopic("");
      setShowCreateForm(false);
      onSelectChannel(created.id);
    },
    onError: (err) => toast.error(getApiErrorMessage(err, "Tạo kênh thất bại")),
  });

  const joinMutation = useMutation({
    mutationFn: joinChannel,
    onSuccess: (joined) => {
      queryClient.invalidateQueries({ queryKey: ["channels", workspaceId] });
      onSelectChannel(joined.id);
    },
    onError: (err) => toast.error(getApiErrorMessage(err, "Tham gia kênh thất bại")),
  });

  const dmMutation = useMutation({
    mutationFn: (targetUserId: string) => openDm(workspaceId, targetUserId),
    onSuccess: (dm) => {
      queryClient.invalidateQueries({ queryKey: ["channels", workspaceId] });
      onSelectChannel(dm.id);
    },
    onError: (err) => toast.error(getApiErrorMessage(err, "Mở DM thất bại")),
  });

  const myChannels = useMemo(
    () => channels.filter((c) => c.kind !== "DM" && c.joined),
    [channels],
  );
  const discoverChannels = useMemo(
    () => channels.filter((c) => c.kind === "PUBLIC" && !c.joined),
    [channels],
  );
  const dmChannels = useMemo(() => channels.filter((c) => c.kind === "DM"), [channels]);
  const otherMembers = useMemo(
    () => members.filter((m) => m.userId !== currentUserId),
    [members, currentUserId],
  );

  // Group joined channels by category (uncategorized first, then named categories alphabetically)
  const channelGroups = useMemo(() => {
    const map = new Map<string, ChannelSummary[]>();
    for (const ch of myChannels) {
      const key = ch.category?.trim() ? ch.category.trim() : UNCATEGORIZED_KEY;
      const list = map.get(key) ?? [];
      list.push(ch);
      map.set(key, list);
    }
    const entries = Array.from(map.entries()).sort(([a], [b]) => {
      if (a === UNCATEGORIZED_KEY) return -1;
      if (b === UNCATEGORIZED_KEY) return 1;
      return a.localeCompare(b, "vi");
    });
    return entries.map(([key, list]) => ({
      key,
      label: key === UNCATEGORIZED_KEY ? "Kênh của tôi" : key,
      channels: list,
    }));
  }, [myChannels]);

  function toggleGroup(key: string) {
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function handleCreate(e: FormEvent) {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      toast.error("Tên kênh không được trống");
      return;
    }
    if (trimmed.length > 80) {
      toast.error("Tên kênh tối đa 80 ký tự");
      return;
    }
    createMutation.mutate();
  }

  return (
    <aside className="flex w-64 shrink-0 flex-col border-r border-[var(--color-border-default)] bg-[var(--color-bg-surface)]">
      <div className="flex h-[50px] items-center justify-between border-b border-[var(--color-border-default)] px-3.5">
        <button
          type="button"
          onClick={() => onSelectChannel(null)}
          className="truncate rounded-[6px] px-1.5 py-1 text-left text-[15px] font-semibold text-[var(--color-text-primary)] transition hover:bg-[var(--color-neutral-100)]"
        >
          {workspaceName}
        </button>
        <button
          type="button"
          onClick={() => setShowCreateForm((v) => !v)}
          title={showCreateForm ? "Đóng" : "Tạo kênh mới"}
          className="cw-btn cw-btn-ghost cw-btn--icon !h-8 !w-8"
        >
          {showCreateForm ? <X size={16} /> : <Plus size={16} />}
        </button>
      </div>

      <div className="border-b border-[var(--color-border-subtle)] px-2.5 py-2">
        <button
          type="button"
          onClick={onOpenQuickSwitcher}
          className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-[8px] border border-[var(--color-border-default)] bg-[var(--color-neutral-50)] px-2.5 py-1.5 text-[12.5px] text-[var(--color-text-muted)] transition hover:border-[var(--color-border-focus)] hover:text-[var(--color-text-primary)]"
        >
          <span className="flex items-center gap-1.5 truncate">
            <Search size={13} className="shrink-0" />
            <span className="truncate">Chuyển nhanh...</span>
          </span>
          <kbd className="rounded-[4px] border border-[var(--color-border-default)] bg-[var(--color-bg-surface)] px-1 py-0.5 font-mono text-[10px]">
            Ctrl K
          </kbd>
        </button>
      </div>

      {showCreateForm && (
        <form
          onSubmit={handleCreate}
          noValidate
          className="space-y-2 border-b border-[var(--color-border-default)] bg-[var(--color-neutral-50)] p-3"
        >
          <input
            type="text"
            required
            maxLength={80}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Tên kênh mới..."
            className="cw-field cw-field--sm"
          />
          <input
            type="text"
            maxLength={50}
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            placeholder="Danh mục (tuỳ chọn, vd: Kỹ thuật)"
            className="cw-field cw-field--sm"
          />
          <input
            type="text"
            maxLength={200}
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder="Mô tả kênh (tuỳ chọn)"
            className="cw-field cw-field--sm"
          />
          <div className="flex items-center gap-2">
            <Select
              value={kind}
              onChange={(val) => setKind(val as "PUBLIC" | "PRIVATE")}
              options={[
                { value: "PUBLIC", label: "Công khai" },
                { value: "PRIVATE", label: "Riêng tư" },
              ]}
              className="flex-1"
            />
            <button
              type="submit"
              disabled={createMutation.isPending}
              className="cw-btn cw-btn-primary cw-btn--sm"
            >
              Tạo
            </button>
          </div>
        </form>
      )}

      <div className="flex-1 space-y-4 overflow-y-auto p-2.5">
        {channelGroups.length === 0 ? (
          <div>
            <div className="px-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
              Kênh của tôi
            </div>
            <div className="mt-1.5 px-2.5 py-1.5 text-[12px] text-[var(--color-text-muted)]">
              Chưa tham gia kênh nào
            </div>
          </div>
        ) : (
          channelGroups.map((group) => {
            const collapsed = collapsedGroups.has(group.key);
            const groupUnread = group.channels.reduce((sum, ch) => sum + ch.unreadCount, 0);
            return (
              <div key={group.key}>
                <button
                  type="button"
                  onClick={() => toggleGroup(group.key)}
                  className="flex w-full cursor-pointer items-center justify-between gap-1 rounded-[6px] px-1.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)] transition hover:bg-[var(--color-neutral-100)] hover:text-[var(--color-text-secondary)]"
                >
                  <span className="flex min-w-0 items-center gap-1">
                    {collapsed ? (
                      <ChevronRight size={12} className="shrink-0" />
                    ) : (
                      <ChevronDown size={12} className="shrink-0" />
                    )}
                    <span className="truncate">{group.label}</span>
                  </span>
                  {collapsed && groupUnread > 0 && (
                    <span className="cw-badge cw-badge-brand !px-1.5 !text-[10px]">
                      {groupUnread}
                    </span>
                  )}
                </button>

                {!collapsed && (
                  <ul className="mt-1 space-y-0.5">
                    {group.channels.map((ch) => {
                      const isActive = ch.id === activeChannelId;
                      const isMuted = ch.notificationLevel === "NONE";
                      const hasDraft = draftChannelIds.has(ch.id);
                      return (
                        <li key={ch.id}>
                          <button
                            type="button"
                            onClick={() => onSelectChannel(ch.id)}
                            className={`flex w-full items-center justify-between gap-2 rounded-[8px] px-2.5 py-1.5 text-left text-[14px] transition ${
                              isActive
                                ? "bg-[var(--color-brand-soft)] font-semibold text-[var(--color-brand-soft-fg)]"
                                : isMuted
                                  ? "font-medium text-[var(--color-text-muted)] hover:bg-[var(--color-neutral-100)] hover:text-[var(--color-text-secondary)]"
                                  : "font-medium text-[var(--color-text-secondary)] hover:bg-[var(--color-neutral-100)] hover:text-[var(--color-text-primary)]"
                            }`}
                          >
                            <span className="flex min-w-0 items-center gap-2">
                              {ch.kind === "PRIVATE" ? (
                                <Lock size={15} className="shrink-0 opacity-75" />
                              ) : (
                                <Hash size={15} className="shrink-0 opacity-75" />
                              )}
                              <span className="truncate">{ch.name}</span>
                            </span>
                            <span className="flex shrink-0 items-center gap-1">
                              {hasDraft && !isActive && (
                                <PenLine
                                  size={12}
                                  className="text-[var(--color-text-muted)]"
                                  aria-label="Có tin nháp"
                                />
                              )}
                              {isMuted && (
                                <BellOff
                                  size={12}
                                  className="text-[var(--color-text-muted)] opacity-75"
                                  aria-label="Đã tắt thông báo"
                                />
                              )}
                              {ch.unreadCount > 0 && (
                                <span
                                  className={`cw-badge !px-1.5 !text-[11px] ${
                                    isMuted ? "cw-badge-neutral" : "cw-badge-brand"
                                  }`}
                                >
                                  {ch.unreadCount}
                                </span>
                              )}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            );
          })
        )}

        {discoverChannels.length > 0 && (
          <div>
            <div className="px-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
              Kênh công khai
            </div>
            <ul className="mt-1.5 space-y-0.5">
              {discoverChannels.map((ch) => (
                <li
                  key={ch.id}
                  className="flex items-center justify-between gap-2 rounded-[8px] px-2.5 py-1.5 text-[13px] text-[var(--color-text-secondary)] hover:bg-[var(--color-neutral-100)]"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <Hash size={14} className="shrink-0 opacity-70" />
                    <span className="truncate">{ch.name}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => joinMutation.mutate(ch.id)}
                    className="cw-btn cw-btn-submit !h-7 !px-2.5 !text-[12px]"
                  >
                    Tham gia
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div>
          <div className="px-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
            Tin nhắn trực tiếp
          </div>
          <ul className="mt-1.5 space-y-0.5">
            {dmChannels.map((ch) => {
              const isActive = ch.id === activeChannelId;
              const peerPresence = ch.dmPeer ? presences.get(ch.dmPeer.userId) : undefined;
              const status = peerPresence?.status ?? "OFFLINE";
              const isMuted = ch.notificationLevel === "NONE";
              const hasDraft = draftChannelIds.has(ch.id);
              const presenceTitle = peerPresence?.customText
                ? `${getPresenceLabel(status)} — ${peerPresence.customText}`
                : getPresenceLabel(status);

              return (
                <li key={ch.id}>
                  <button
                    type="button"
                    onClick={() => onSelectChannel(ch.id)}
                    className={`flex w-full items-center justify-between gap-2 rounded-[8px] px-2.5 py-1.5 text-left text-[14px] transition ${
                      isActive
                        ? "bg-[var(--color-brand-soft)] font-semibold text-[var(--color-brand-soft-fg)]"
                        : isMuted
                          ? "font-medium text-[var(--color-text-muted)] hover:bg-[var(--color-neutral-100)] hover:text-[var(--color-text-secondary)]"
                          : "font-medium text-[var(--color-text-secondary)] hover:bg-[var(--color-neutral-100)] hover:text-[var(--color-text-primary)]"
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="relative flex shrink-0 items-center">
                        <AtSign size={15} className="opacity-75" />
                        <span
                          title={presenceTitle}
                          className={`absolute -right-0.5 -bottom-0.5 h-2 w-2 rounded-full ring-2 ring-[var(--color-bg-surface)] ${getPresenceDotClass(
                            status,
                          )}`}
                        />
                      </span>
                      <span className="truncate">{ch.dmPeer?.displayName ?? "DM"}</span>
                      {peerPresence?.customEmoji && (
                        <span title={peerPresence.customText ?? undefined} className="text-[12px]">
                          {peerPresence.customEmoji}
                        </span>
                      )}
                    </span>
                    <span className="flex shrink-0 items-center gap-1">
                      {hasDraft && !isActive && (
                        <PenLine size={12} className="text-[var(--color-text-muted)]" />
                      )}
                      {isMuted && (
                        <BellOff size={12} className="text-[var(--color-text-muted)] opacity-75" />
                      )}
                      {ch.unreadCount > 0 && (
                        <span
                          className={`cw-badge !px-1.5 !text-[11px] ${
                            isMuted ? "cw-badge-neutral" : "cw-badge-brand"
                          }`}
                        >
                          {ch.unreadCount}
                        </span>
                      )}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>

          {otherMembers.length > 0 && (
            <div className="mt-2 px-1">
              <Select
                value=""
                placeholder="+ Nhắn tin với thành viên..."
                options={otherMembers.map((m) => ({
                  value: m.userId,
                  label: m.displayName,
                }))}
                onChange={(userId) => {
                  if (userId) dmMutation.mutate(userId);
                }}
              />
            </div>
          )}
        </div>
      </div>

      <div className="border-t border-[var(--color-border-default)] p-2">
        <button
          type="button"
          onClick={() => onSelectChannel(null)}
          className={`cw-btn w-full justify-start !h-9 !px-2.5 !text-[13px] ${
            activeChannelId === null ? "cw-btn-secondary" : "cw-btn-ghost"
          }`}
        >
          <Settings size={15} />
          <span>Quản lý Workspace</span>
        </button>
      </div>

      {footer && (
        <div className="border-t border-[var(--color-border-default)] p-2">{footer}</div>
      )}
    </aside>
  );
}
