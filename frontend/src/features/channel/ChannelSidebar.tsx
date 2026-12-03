import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { ApiError } from "../../shared/api/httpClient";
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
  activeChannelId: string | null;
  onSelectChannel: (channelId: string | null) => void;
  onError: (message: string | null) => void;
}

export function ChannelSidebar({
  workspaceId,
  workspaceName,
  currentUserId,
  channels,
  members,
  activeChannelId,
  onSelectChannel,
  onError,
}: ChannelSidebarProps) {
  const queryClient = useQueryClient();
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<"PUBLIC" | "PRIVATE">("PUBLIC");

  const createMutation = useMutation({
    mutationFn: () => createChannel(workspaceId, { name: name.trim(), kind }),
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ["channels", workspaceId] });
      setName("");
      setShowCreateForm(false);
      onError(null);
      onSelectChannel(created.id);
    },
    onError: (err) => onError(err instanceof ApiError ? err.message : "Tạo kênh thất bại"),
  });

  const joinMutation = useMutation({
    mutationFn: joinChannel,
    onSuccess: (joined) => {
      queryClient.invalidateQueries({ queryKey: ["channels", workspaceId] });
      onError(null);
      onSelectChannel(joined.id);
    },
    onError: (err) => onError(err instanceof ApiError ? err.message : "Tham gia kênh thất bại"),
  });

  const dmMutation = useMutation({
    mutationFn: (targetUserId: string) => openDm(workspaceId, targetUserId),
    onSuccess: (dm) => {
      queryClient.invalidateQueries({ queryKey: ["channels", workspaceId] });
      onError(null);
      onSelectChannel(dm.id);
    },
    onError: (err) => onError(err instanceof ApiError ? err.message : "Mở DM thất bại"),
  });

  const myChannels = channels.filter((c) => c.kind !== "DM" && c.joined);
  const discoverChannels = channels.filter((c) => c.kind === "PUBLIC" && !c.joined);
  const dmChannels = channels.filter((c) => c.kind === "DM");
  const otherMembers = members.filter((m) => m.userId !== currentUserId);

  function handleCreate(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    createMutation.mutate();
  }

  return (
    <aside className="flex w-64 flex-col border-r border-slate-800 bg-slate-900/70">
      <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
        <button
          type="button"
          onClick={() => onSelectChannel(null)}
          className="truncate text-left text-sm font-semibold text-white hover:text-indigo-300"
        >
          {workspaceName}
        </button>
        <button
          type="button"
          onClick={() => setShowCreateForm((v) => !v)}
          title="Tạo kênh mới"
          className="rounded px-1.5 py-0.5 text-sm text-slate-400 hover:bg-slate-800 hover:text-white"
        >
          +
        </button>
      </div>

      {showCreateForm && (
        <form onSubmit={handleCreate} className="space-y-2 border-b border-slate-800 p-3">
          <input
            type="text"
            required
            maxLength={80}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Tên kênh..."
            className="w-full rounded border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs focus:border-indigo-500 focus:outline-none"
          />
          <div className="flex items-center gap-2">
            <select
              value={kind}
              onChange={(e) => setKind(e.target.value as "PUBLIC" | "PRIVATE")}
              className="flex-1 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs"
            >
              <option value="PUBLIC">Công khai (#)</option>
              <option value="PRIVATE">Riêng tư (🔒)</option>
            </select>
            <button
              type="submit"
              disabled={createMutation.isPending}
              className="rounded bg-indigo-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-indigo-500"
            >
              Tạo
            </button>
          </div>
        </form>
      )}

      <div className="flex-1 space-y-5 overflow-y-auto p-3 text-sm">
        <div>
          <div className="px-2 text-xs font-semibold uppercase tracking-wide text-slate-400">
            Kênh của tôi
          </div>
          <ul className="mt-1 space-y-0.5">
            {myChannels.map((ch) => (
              <li key={ch.id}>
                <button
                  type="button"
                  onClick={() => onSelectChannel(ch.id)}
                  className={`flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left transition ${
                    ch.id === activeChannelId
                      ? "bg-indigo-600/20 text-indigo-200"
                      : "text-slate-300 hover:bg-slate-800"
                  }`}
                >
                  <span className="truncate">
                    {ch.kind === "PRIVATE" ? "🔒 " : "# "}
                    {ch.name}
                  </span>
                  {ch.unreadCount > 0 && (
                    <span className="rounded-full bg-indigo-600 px-1.5 text-[11px] font-medium text-white">
                      {ch.unreadCount}
                    </span>
                  )}
                </button>
              </li>
            ))}
            {myChannels.length === 0 && (
              <li className="px-2 py-1 text-xs text-slate-500">Chưa tham gia kênh nào</li>
            )}
          </ul>
        </div>

        {discoverChannels.length > 0 && (
          <div>
            <div className="px-2 text-xs font-semibold uppercase tracking-wide text-slate-400">
              Kênh công khai
            </div>
            <ul className="mt-1 space-y-0.5">
              {discoverChannels.map((ch) => (
                <li
                  key={ch.id}
                  className="flex items-center justify-between rounded-lg px-2 py-1.5 text-slate-400 hover:bg-slate-800/60"
                >
                  <span className="truncate"># {ch.name}</span>
                  <button
                    type="button"
                    onClick={() => joinMutation.mutate(ch.id)}
                    className="rounded bg-slate-800 px-2 py-0.5 text-xs text-indigo-300 hover:bg-indigo-600 hover:text-white"
                  >
                    Tham gia
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div>
          <div className="px-2 text-xs font-semibold uppercase tracking-wide text-slate-400">
            Tin nhắn trực tiếp
          </div>
          <ul className="mt-1 space-y-0.5">
            {dmChannels.map((ch) => (
              <li key={ch.id}>
                <button
                  type="button"
                  onClick={() => onSelectChannel(ch.id)}
                  className={`flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left transition ${
                    ch.id === activeChannelId
                      ? "bg-indigo-600/20 text-indigo-200"
                      : "text-slate-300 hover:bg-slate-800"
                  }`}
                >
                  <span className="truncate">@ {ch.dmPeer?.displayName ?? "DM"}</span>
                  {ch.unreadCount > 0 && (
                    <span className="rounded-full bg-indigo-600 px-1.5 text-[11px] font-medium text-white">
                      {ch.unreadCount}
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>

          {otherMembers.length > 0 && (
            <div className="mt-2 px-2">
              <select
                defaultValue=""
                onChange={(e) => {
                  if (e.target.value) {
                    dmMutation.mutate(e.target.value);
                    e.target.value = "";
                  }
                }}
                className="w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-300"
              >
                <option value="">+ Nhắn tin với...</option>
                {otherMembers.map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {m.displayName}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      </div>

      <div className="border-t border-slate-800 p-3">
        <button
          type="button"
          onClick={() => onSelectChannel(null)}
          className="w-full rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
        >
          Quản lý Workspace & Lời mời
        </button>
      </div>
    </aside>
  );
}
