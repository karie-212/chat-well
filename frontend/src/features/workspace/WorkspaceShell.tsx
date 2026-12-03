import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { ApiError } from "../../shared/api/httpClient";
import { useAuth } from "../auth/AuthContext";
import {
  archiveChannel,
  fetchChannels,
  inviteToChannel,
  leaveChannel,
} from "../channel/channelApi";
import { ChannelSidebar } from "../channel/ChannelSidebar";
import {
  acceptInvite,
  createInvite,
  createWorkspace,
  fetchInvites,
  fetchMembers,
  fetchWorkspaces,
  revokeInvite,
  updateMemberRole,
  type CreatedInviteResponse,
} from "./workspaceApi";

function slugify(input: string): string {
  return input
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 50);
}

export function WorkspaceShell() {
  const { user, logout } = useAuth();
  const queryClient = useQueryClient();

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedChannelId, setSelectedChannelId] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [wsName, setWsName] = useState("");
  const [wsSlug, setWsSlug] = useState("");
  const [joinToken, setJoinToken] = useState("");
  const [createdInvite, setCreatedInvite] = useState<CreatedInviteResponse | null>(null);
  const [inviteRole, setInviteRole] = useState<"MEMBER" | "ADMIN">("MEMBER");
  const [inviteMaxUses, setInviteMaxUses] = useState(5);
  const [feedback, setFeedback] = useState<string | null>(null);

  const workspacesQuery = useQuery({
    queryKey: ["workspaces"],
    queryFn: fetchWorkspaces,
  });

  const workspaces = workspacesQuery.data ?? [];
  const activeWorkspace =
    workspaces.find((w) => w.id === selectedId) ?? workspaces[0] ?? null;
  const activeId = activeWorkspace?.id ?? null;
  const canManageInvites =
    activeWorkspace?.role === "OWNER" || activeWorkspace?.role === "ADMIN";

  const membersQuery = useQuery({
    queryKey: ["workspace-members", activeId],
    queryFn: () => fetchMembers(activeId!),
    enabled: Boolean(activeId),
  });

  const channelsQuery = useQuery({
    queryKey: ["channels", activeId],
    queryFn: () => fetchChannels(activeId!),
    enabled: Boolean(activeId),
  });

  const invitesQuery = useQuery({
    queryKey: ["workspace-invites", activeId],
    queryFn: () => fetchInvites(activeId!),
    enabled: Boolean(activeId && canManageInvites),
  });

  const channels = channelsQuery.data ?? [];
  const activeChannel =
    channels.find((c) => c.id === selectedChannelId && c.joined) ?? null;

  const createWsMutation = useMutation({
    mutationFn: createWorkspace,
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ["workspaces"] });
      setSelectedId(created.id);
      setSelectedChannelId(null);
      setWsName("");
      setWsSlug("");
      setShowCreate(false);
      setFeedback(null);
    },
    onError: (err) => setFeedback(err instanceof ApiError ? err.message : "Tạo workspace thất bại"),
  });

  const joinMutation = useMutation({
    mutationFn: acceptInvite,
    onSuccess: (joined) => {
      queryClient.invalidateQueries({ queryKey: ["workspaces"] });
      setSelectedId(joined.id);
      setSelectedChannelId(null);
      setJoinToken("");
      setFeedback(`Đã tham gia workspace ${joined.name}`);
    },
    onError: (err) => setFeedback(err instanceof ApiError ? err.message : "Không thể tham gia"),
  });

  const createInviteMutation = useMutation({
    mutationFn: (payload: { role: "ADMIN" | "MEMBER"; maxUses: number; expiresInHours: number }) =>
      createInvite(activeId!, payload),
    onSuccess: (res) => {
      setCreatedInvite(res);
      queryClient.invalidateQueries({ queryKey: ["workspace-invites", activeId] });
      setFeedback(null);
    },
    onError: (err) => setFeedback(err instanceof ApiError ? err.message : "Tạo lời mời thất bại"),
  });

  const revokeInviteMutation = useMutation({
    mutationFn: (inviteId: string) => revokeInvite(activeId!, inviteId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["workspace-invites", activeId] });
    },
  });

  const roleMutation = useMutation({
    mutationFn: ({ userId, role }: { userId: string; role: "ADMIN" | "MEMBER" }) =>
      updateMemberRole(activeId!, userId, role),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["workspace-members", activeId] });
    },
  });

  const inviteChannelMutation = useMutation({
    mutationFn: ({ channelId, userId }: { channelId: string; userId: string }) =>
      inviteToChannel(channelId, userId),
    onSuccess: () => setFeedback("Đã thêm thành viên vào kênh"),
    onError: (err) => setFeedback(err instanceof ApiError ? err.message : "Không thể mời vào kênh"),
  });

  const leaveChannelMutation = useMutation({
    mutationFn: leaveChannel,
    onSuccess: () => {
      setSelectedChannelId(null);
      queryClient.invalidateQueries({ queryKey: ["channels", activeId] });
    },
    onError: (err) => setFeedback(err instanceof ApiError ? err.message : "Không thể rời kênh"),
  });

  const archiveChannelMutation = useMutation({
    mutationFn: archiveChannel,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["channels", activeId] });
      setFeedback("Đã lưu trữ kênh");
    },
    onError: (err) => setFeedback(err instanceof ApiError ? err.message : "Không thể lưu trữ kênh"),
  });

  function handleCreateWorkspace(e: FormEvent) {
    e.preventDefault();
    createWsMutation.mutate({ name: wsName.trim(), slug: wsSlug.trim() || slugify(wsName) });
  }

  function handleJoin(e: FormEvent) {
    e.preventDefault();
    if (!joinToken.trim()) return;
    joinMutation.mutate(joinToken.trim());
  }

  return (
    <div className="flex min-h-screen bg-slate-950 text-slate-100">
      <aside className="flex w-16 flex-col items-center gap-3 border-r border-slate-800 bg-slate-900 py-4">
        {workspaces.map((ws) => {
          const isActive = ws.id === activeId;
          return (
            <button
              key={ws.id}
              type="button"
              title={`${ws.name} (${ws.slug})`}
              onClick={() => {
                setSelectedId(ws.id);
                setSelectedChannelId(null);
                setCreatedInvite(null);
                setFeedback(null);
              }}
              className={`flex h-11 w-11 items-center justify-center rounded-xl text-sm font-bold transition ${
                isActive
                  ? "bg-indigo-600 text-white ring-2 ring-indigo-400"
                  : "bg-slate-800 text-slate-300 hover:bg-slate-700"
              }`}
            >
              {ws.name.slice(0, 2).toUpperCase()}
            </button>
          );
        })}

        <button
          type="button"
          title="Tạo workspace mới"
          onClick={() => {
            setSelectedChannelId(null);
            setShowCreate((v) => !v);
          }}
          className="flex h-11 w-11 items-center justify-center rounded-xl border border-dashed border-slate-600 text-lg text-slate-300 hover:border-indigo-400 hover:text-white"
        >
          +
        </button>

        <div className="mt-auto">
          <button
            type="button"
            onClick={logout}
            title="Đăng xuất"
            className="rounded-lg px-2 py-1 text-xs text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            Thoát
          </button>
        </div>
      </aside>

      {activeWorkspace && user && (
        <ChannelSidebar
          workspaceId={activeWorkspace.id}
          workspaceName={activeWorkspace.name}
          currentUserId={user.id}
          channels={channels}
          members={membersQuery.data ?? []}
          activeChannelId={activeChannel?.id ?? null}
          onSelectChannel={(id) => {
            setSelectedChannelId(id);
            setFeedback(null);
          }}
          onError={setFeedback}
        />
      )}

      <main className="flex-1 p-6">
        {activeChannel ? (
          <div className="flex h-full flex-col">
            <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
              <div>
                <h1 className="text-lg font-semibold">
                  {activeChannel.kind === "DM"
                    ? `@ ${activeChannel.dmPeer?.displayName ?? "DM"}`
                    : `${activeChannel.kind === "PRIVATE" ? "🔒 " : "# "}${activeChannel.name}`}
                </h1>
                <p className="text-xs text-slate-400">
                  {activeChannel.archivedAt ? "Kênh đã lưu trữ (chỉ đọc)" : `Loại: ${activeChannel.kind}`}
                </p>
              </div>

              {activeChannel.kind !== "DM" && (
                <div className="flex flex-wrap items-center gap-2">
                  {!activeChannel.archivedAt && (
                    <select
                      defaultValue=""
                      onChange={(e) => {
                        if (e.target.value) {
                          inviteChannelMutation.mutate({
                            channelId: activeChannel.id,
                            userId: e.target.value,
                          });
                          e.target.value = "";
                        }
                      }}
                      className="rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs text-slate-200"
                    >
                      <option value="">+ Thêm thành viên...</option>
                      {(membersQuery.data ?? [])
                        .filter((m) => m.userId !== user?.id)
                        .map((m) => (
                          <option key={m.userId} value={m.userId}>
                            {m.displayName}
                          </option>
                        ))}
                    </select>
                  )}

                  {canManageInvites && !activeChannel.archivedAt && (
                    <button
                      type="button"
                      onClick={() => archiveChannelMutation.mutate(activeChannel.id)}
                      className="rounded-lg border border-amber-500/40 px-2.5 py-1 text-xs text-amber-300 hover:bg-amber-500/10"
                    >
                      Lưu trữ
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => leaveChannelMutation.mutate(activeChannel.id)}
                    className="rounded-lg border border-slate-700 px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-800"
                  >
                    Rời kênh
                  </button>
                </div>
              )}
            </header>

            {feedback && (
              <div className="mt-4 rounded-lg border border-indigo-500/40 bg-indigo-500/10 px-4 py-2 text-sm text-indigo-200">
                {feedback}
              </div>
            )}

            <div className="mt-8 flex flex-1 items-center justify-center rounded-xl border border-dashed border-slate-800 p-8 text-center text-sm text-slate-400">
              Kênh đã sẵn sàng — khung gửi & nhận tin nhắn realtime sẽ được nối vào đây ở Phase 4 & 5.
            </div>
          </div>
        ) : (
          <>
            <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
              <div>
                <h1 className="text-xl font-semibold">
                  {activeWorkspace ? activeWorkspace.name : "Chưa có workspace"}
                </h1>
                <p className="text-sm text-slate-400">
                  {activeWorkspace
                    ? `/${activeWorkspace.slug} · Vai trò: ${activeWorkspace.role}`
                    : `Xin chào ${user?.displayName} — hãy tạo hoặc tham gia một workspace`}
                </p>
              </div>

              <form onSubmit={handleJoin} className="flex items-center gap-2">
                <input
                  type="text"
                  value={joinToken}
                  onChange={(e) => setJoinToken(e.target.value)}
                  placeholder="Nhập mã lời mời..."
                  className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-sm focus:border-indigo-500 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={joinMutation.isPending}
                  className="rounded-lg bg-slate-800 px-3 py-1.5 text-sm hover:bg-slate-700"
                >
                  Tham gia
                </button>
              </form>
            </header>

            {feedback && (
              <div className="mt-4 rounded-lg border border-indigo-500/40 bg-indigo-500/10 px-4 py-2 text-sm text-indigo-200">
                {feedback}
              </div>
            )}

            {(showCreate || (!workspacesQuery.isLoading && workspaces.length === 0)) && (
              <form
                onSubmit={handleCreateWorkspace}
                className="mt-6 max-w-md space-y-3 rounded-xl border border-slate-800 bg-slate-900 p-5"
              >
                <h2 className="font-semibold">Tạo Workspace mới</h2>
                <div>
                  <label className="block text-xs text-slate-400">Tên workspace</label>
                  <input
                    type="text"
                    required
                    value={wsName}
                    onChange={(e) => {
                      setWsName(e.target.value);
                      setWsSlug(slugify(e.target.value));
                    }}
                    placeholder="Ví dụ: Engineering"
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400">Slug</label>
                  <input
                    type="text"
                    required
                    value={wsSlug}
                    onChange={(e) => setWsSlug(e.target.value)}
                    placeholder="engineering"
                    className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
                  />
                </div>
                <button
                  type="submit"
                  disabled={createWsMutation.isPending}
                  className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500"
                >
                  {createWsMutation.isPending ? "Đang tạo..." : "Tạo workspace"}
                </button>
              </form>
            )}

            {activeWorkspace && (
              <div className="mt-6 grid gap-6 lg:grid-cols-2">
                <section className="rounded-xl border border-slate-800 bg-slate-900 p-5">
                  <h2 className="font-semibold">Thành viên ({membersQuery.data?.length ?? 0})</h2>
                  <ul className="mt-3 divide-y divide-slate-800">
                    {(membersQuery.data ?? []).map((member) => (
                      <li key={member.userId} className="flex items-center justify-between py-2.5 text-sm">
                        <div>
                          <div className="font-medium text-slate-100">{member.displayName}</div>
                          <div className="text-xs text-slate-400">{member.email}</div>
                        </div>
                        {activeWorkspace.role === "OWNER" && member.role !== "OWNER" ? (
                          <select
                            value={member.role}
                            onChange={(e) =>
                              roleMutation.mutate({
                                userId: member.userId,
                                role: e.target.value as "ADMIN" | "MEMBER",
                              })
                            }
                            className="rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs"
                          >
                            <option value="MEMBER">MEMBER</option>
                            <option value="ADMIN">ADMIN</option>
                          </select>
                        ) : (
                          <span className="rounded bg-slate-800 px-2 py-0.5 text-xs text-slate-300">
                            {member.role}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                </section>

                {canManageInvites && (
                  <section className="rounded-xl border border-slate-800 bg-slate-900 p-5">
                    <h2 className="font-semibold">Lời mời tham gia</h2>
                    <div className="mt-3 flex flex-wrap items-end gap-2">
                      <div>
                        <label className="block text-xs text-slate-400">Vai trò</label>
                        <select
                          value={inviteRole}
                          onChange={(e) => setInviteRole(e.target.value as "MEMBER" | "ADMIN")}
                          className="mt-1 rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-sm"
                        >
                          <option value="MEMBER">MEMBER</option>
                          <option value="ADMIN">ADMIN</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs text-slate-400">Số lượt tối đa</label>
                        <input
                          type="number"
                          min={1}
                          max={1000}
                          value={inviteMaxUses}
                          onChange={(e) => setInviteMaxUses(Number(e.target.value))}
                          className="mt-1 w-24 rounded border border-slate-700 bg-slate-950 px-2 py-1.5 text-sm"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          createInviteMutation.mutate({
                            role: inviteRole,
                            maxUses: inviteMaxUses,
                            expiresInHours: 48,
                          })
                        }
                        className="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-500"
                      >
                        Tạo mã mời
                      </button>
                    </div>

                    {createdInvite && (
                      <div className="mt-4 rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs text-emerald-200">
                        <div>Mã mời (chỉ hiển thị 1 lần):</div>
                        <code className="mt-1 block break-all rounded bg-slate-950 p-2 text-emerald-300">
                          {createdInvite.token}
                        </code>
                        <div className="mt-1 text-slate-400">
                          Hoặc gửi link: {window.location.origin}/invite/{createdInvite.token}
                        </div>
                      </div>
                    )}

                    <ul className="mt-4 divide-y divide-slate-800 text-sm">
                      {(invitesQuery.data ?? []).map((inv) => (
                        <li key={inv.id} className="flex items-center justify-between py-2">
                          <div>
                            <span className="font-medium">{inv.role}</span>{" "}
                            <span className="text-xs text-slate-400">
                              ({inv.usedCount}/{inv.maxUses} lượt)
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => revokeInviteMutation.mutate(inv.id)}
                            className="text-xs text-red-400 hover:underline"
                          >
                            Thu hồi
                          </button>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}
