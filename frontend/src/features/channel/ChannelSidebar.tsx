import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AtSign, Hash, Lock, Plus, Settings, X } from "lucide-react";
import { useState, type FormEvent } from "react";
import { getApiErrorMessage } from "../../shared/api/httpClient";
import { Select } from "../../shared/ui/Select";
import { useToast } from "../../shared/ui/Toast";
import type { MemberSummary } from "../workspace/workspaceApi";
import {
  createChannel,
  joinChannel,
  openDm,
  type ChannelSummary,
} from "./channelApi";

interface ChannelSidebarProps {
  workspaceId: string;
  workspaceName: string;
  currentUserId: string;
  channels: ChannelSummary[];
  members: MemberSummary[];
  onlineUserIds: Set<string>;
  activeChannelId: string | null;
  onSelectChannel: (channelId: string | null) => void;
}

export function ChannelSidebar({
  workspaceId,
  workspaceName,
  currentUserId,
  channels,
  members,
  onlineUserIds,
  activeChannelId,
  onSelectChannel,
}: ChannelSidebarProps) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<"PUBLIC" | "PRIVATE">("PUBLIC");

  const createMutation = useMutation({
    mutationFn: () => createChannel(workspaceId, { name: name.trim(), kind }),
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ["channels", workspaceId] });
      setName("");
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

  const myChannels = channels.filter((c) => c.kind !== "DM" && c.joined);
  const discoverChannels = channels.filter((c) => c.kind === "PUBLIC" && !c.joined);
  const dmChannels = channels.filter((c) => c.kind === "DM");
  const otherMembers = members.filter((m) => m.userId !== currentUserId);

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

      <div className="flex-1 space-y-5 overflow-y-auto p-2.5">
        <div>
          <div className="px-2 text-[11px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
            Kênh của tôi
          </div>
          <ul className="mt-1.5 space-y-0.5">
            {myChannels.map((ch) => {
              const isActive = ch.id === activeChannelId;
              return (
                <li key={ch.id}>
                  <button
                    type="button"
                    onClick={() => onSelectChannel(ch.id)}
                    className={`flex w-full items-center justify-between gap-2 rounded-[8px] px-2.5 py-1.5 text-left text-[14px] transition ${
                      isActive
                        ? "bg-[var(--color-brand-soft)] font-semibold text-[var(--color-brand-soft-fg)]"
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
                    {ch.unreadCount > 0 && (
                      <span className="cw-badge cw-badge-brand !px-1.5 !text-[11px]">
                        {ch.unreadCount}
                      </span>
                    )}
                  </button>
                </li>
              );
            })}
            {myChannels.length === 0 && (
              <li className="px-2.5 py-1.5 text-[12px] text-[var(--color-text-muted)]">
                Chưa tham gia kênh nào
              </li>
            )}
          </ul>
        </div>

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
              const peerOnline = Boolean(ch.dmPeer && onlineUserIds.has(ch.dmPeer.userId));
              return (
                <li key={ch.id}>
                  <button
                    type="button"
                    onClick={() => onSelectChannel(ch.id)}
                    className={`flex w-full items-center justify-between gap-2 rounded-[8px] px-2.5 py-1.5 text-left text-[14px] transition ${
                      isActive
                        ? "bg-[var(--color-brand-soft)] font-semibold text-[var(--color-brand-soft-fg)]"
                        : "font-medium text-[var(--color-text-secondary)] hover:bg-[var(--color-neutral-100)] hover:text-[var(--color-text-primary)]"
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="relative flex shrink-0 items-center">
                        <AtSign size={15} className="opacity-75" />
                        <span
                          title={peerOnline ? "Đang trực tuyến" : "Ngoại tuyến"}
                          className={`absolute -right-0.5 -bottom-0.5 h-2 w-2 rounded-full ring-2 ring-[var(--color-bg-surface)] ${
                            peerOnline ? "bg-emerald-500" : "bg-[var(--color-neutral-200)]"
                          }`}
                        />
                      </span>
                      <span className="truncate">{ch.dmPeer?.displayName ?? "DM"}</span>
                    </span>
                    {ch.unreadCount > 0 && (
                      <span className="cw-badge cw-badge-brand !px-1.5 !text-[11px]">
                        {ch.unreadCount}
                      </span>
                    )}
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

      <div className="border-t border-[var(--color-border-default)] p-2.5">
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
    </aside>
  );
}
