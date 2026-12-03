import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Archive,
  AtSign,
  Check,
  Copy,
  Hash,
  KeyRound,
  Lock,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  Plus,
  Sun,
  Trash2,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { useState, type FormEvent } from "react";
import { ApiError } from "../../shared/api/httpClient";
import { useTheme } from "../../shared/hooks/useTheme";
import { Select } from "../../shared/ui/Select";
import { useAuth } from "../auth/AuthContext";
import {
  archiveChannel,
  fetchChannels,
  inviteToChannel,
  leaveChannel,
} from "../channel/channelApi";
import { ChannelSidebar } from "../channel/ChannelSidebar";
import { ChatPane } from "../chat/ChatPane";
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

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }
  return name.slice(0, 2).toUpperCase();
}

export function WorkspaceShell() {
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const queryClient = useQueryClient();

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedChannelId, setSelectedChannelId] = useState<string | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [wsName, setWsName] = useState("");
  const [wsSlug, setWsSlug] = useState("");
  const [joinToken, setJoinToken] = useState("");
  const [createdInvite, setCreatedInvite] = useState<CreatedInviteResponse | null>(null);
  const [copiedToken, setCopiedToken] = useState(false);
  const [inviteRole, setInviteRole] = useState<"MEMBER" | "ADMIN">("MEMBER");
  const [inviteMaxUses, setInviteMaxUses] = useState(5);
  const [feedback, setFeedback] = useState<{ kind: "info" | "error"; text: string } | null>(null);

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
    onError: (err) =>
      setFeedback({ kind: "error", text: err instanceof ApiError ? err.message : "Tạo workspace thất bại" }),
  });

  const joinMutation = useMutation({
    mutationFn: acceptInvite,
    onSuccess: (joined) => {
      queryClient.invalidateQueries({ queryKey: ["workspaces"] });
      setSelectedId(joined.id);
      setSelectedChannelId(null);
      setJoinToken("");
      setFeedback({ kind: "info", text: `Đã tham gia workspace ${joined.name}` });
    },
    onError: (err) =>
      setFeedback({ kind: "error", text: err instanceof ApiError ? err.message : "Không thể tham gia" }),
  });

  const createInviteMutation = useMutation({
    mutationFn: (payload: { role: "ADMIN" | "MEMBER"; maxUses: number; expiresInHours: number }) =>
      createInvite(activeId!, payload),
    onSuccess: (res) => {
      setCreatedInvite(res);
      setCopiedToken(false);
      queryClient.invalidateQueries({ queryKey: ["workspace-invites", activeId] });
      setFeedback(null);
    },
    onError: (err) =>
      setFeedback({ kind: "error", text: err instanceof ApiError ? err.message : "Tạo lời mời thất bại" }),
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
    onSuccess: () => setFeedback({ kind: "info", text: "Đã thêm thành viên vào kênh" }),
    onError: (err) =>
      setFeedback({ kind: "error", text: err instanceof ApiError ? err.message : "Không thể mời vào kênh" }),
  });

  const leaveChannelMutation = useMutation({
    mutationFn: leaveChannel,
    onSuccess: () => {
      setSelectedChannelId(null);
      queryClient.invalidateQueries({ queryKey: ["channels", activeId] });
    },
    onError: (err) =>
      setFeedback({ kind: "error", text: err instanceof ApiError ? err.message : "Không thể rời kênh" }),
  });

  const archiveChannelMutation = useMutation({
    mutationFn: archiveChannel,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["channels", activeId] });
      setFeedback({ kind: "info", text: "Đã lưu trữ kênh" });
    },
    onError: (err) =>
      setFeedback({ kind: "error", text: err instanceof ApiError ? err.message : "Không thể lưu trữ kênh" }),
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

  function handleCopyInvite(token: string) {
    navigator.clipboard?.writeText(token);
    setCopiedToken(true);
    setTimeout(() => setCopiedToken(false), 1800);
  }

  const navigationRails = (
    <div className="flex h-full shrink-0">
      <aside className="flex w-[60px] shrink-0 flex-col items-center gap-2.5 border-r border-[var(--color-border-default)] bg-[var(--color-neutral-50)] py-3">
        <div
          title="Chat-Well"
          className="mb-1 flex h-9 w-9 items-center justify-center rounded-[8px] bg-[var(--color-action-primary)] text-[var(--color-text-on-action)]"
        >
          <MessageSquare size={18} strokeWidth={2} />
        </div>

        <div className="h-px w-7 bg-[var(--color-border-default)]" />

        {workspaces.map((ws) => {
          const isActive = ws.id === activeId;
          return (
            <button
              key={ws.id}
              type="button"
              title={`${ws.name} (/${ws.slug})`}
              onClick={() => {
                setSelectedId(ws.id);
                setSelectedChannelId(null);
                setCreatedInvite(null);
                setFeedback(null);
              }}
              className={`flex h-10 w-10 items-center justify-center rounded-[10px] border text-[13px] font-bold transition ${
                isActive
                  ? "border-[var(--color-action-primary)] bg-[var(--color-brand-soft)] text-[var(--color-brand-soft-fg)]"
                  : "border-[var(--color-border-default)] bg-[var(--color-bg-surface)] text-[var(--color-text-secondary)] hover:bg-[var(--color-neutral-100)] hover:text-[var(--color-text-primary)]"
              }`}
            >
              {getInitials(ws.name)}
            </button>
          );
        })}

        <button
          type="button"
          title="Tạo workspace mới"
          onClick={() => {
            setSelectedChannelId(null);
            setShowCreate((v) => !v);
            setMobileNavOpen(false);
          }}
          className="flex h-10 w-10 items-center justify-center rounded-[10px] border border-dashed border-[var(--color-border-input)] bg-transparent text-[var(--color-text-muted)] transition hover:border-[var(--color-border-focus)] hover:bg-[var(--color-neutral-100)] hover:text-[var(--color-text-primary)]"
        >
          <Plus size={18} />
        </button>

        <div className="mt-auto flex flex-col items-center gap-1.5">
          <button
            type="button"
            onClick={toggleTheme}
            title={theme === "dark" ? "Chuyển giao diện sáng" : "Chuyển giao diện tối"}
            className="cw-btn cw-btn-ghost cw-btn--icon"
          >
            {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
          </button>

          <button
            type="button"
            onClick={logout}
            title="Đăng xuất"
            className="cw-btn cw-btn-ghost cw-btn--icon hover:!text-[var(--color-danger)]"
          >
            <LogOut size={17} />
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
            setMobileNavOpen(false);
          }}
          onError={(msg) => setFeedback(msg ? { kind: "error", text: msg } : null)}
        />
      )}
    </div>
  );

  return (
    <div className="flex h-screen overflow-hidden bg-[var(--color-bg-page)] text-[var(--color-text-primary)]">
      <div className="hidden h-full md:flex">{navigationRails}</div>

      {mobileNavOpen && (
        <div className="fixed inset-0 z-40 flex md:hidden">
          <div className="relative z-10 flex h-full">{navigationRails}</div>
          <button
            type="button"
            aria-label="Đóng thanh điều hướng"
            onClick={() => setMobileNavOpen(false)}
            className="flex-1 bg-black/35"
          />
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-[50px] shrink-0 items-center justify-between gap-3 border-b border-[var(--color-border-default)] bg-[var(--color-bg-surface)] px-3 sm:px-5">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setMobileNavOpen((v) => !v)}
              aria-label="Mở menu"
              className="cw-btn cw-btn-ghost cw-btn--icon !h-8 !w-8 md:hidden"
            >
              {mobileNavOpen ? <X size={17} /> : <Menu size={17} />}
            </button>

            {activeChannel ? (
              <>
                {activeChannel.kind === "DM" ? (
                  <AtSign size={17} className="shrink-0 text-[var(--color-text-muted)]" />
                ) : activeChannel.kind === "PRIVATE" ? (
                  <Lock size={17} className="shrink-0 text-[var(--color-text-muted)]" />
                ) : (
                  <Hash size={17} className="shrink-0 text-[var(--color-text-muted)]" />
                )}
                <h1 className="truncate text-[15px] font-semibold text-[var(--color-text-primary)]">
                  {activeChannel.kind === "DM"
                    ? activeChannel.dmPeer?.displayName ?? "DM"
                    : activeChannel.name}
                </h1>
                {activeChannel.archivedAt && (
                  <span className="cw-badge cw-badge-warn">Đã lưu trữ</span>
                )}
              </>
            ) : (
              <>
                <h1 className="truncate text-[15px] font-semibold text-[var(--color-text-primary)]">
                  {activeWorkspace ? activeWorkspace.name : "Chưa có workspace"}
                </h1>
                {activeWorkspace && (
                  <>
                    <span className="hidden font-mono text-[12px] text-[var(--color-text-muted)] sm:inline">
                      /{activeWorkspace.slug}
                    </span>
                    <span className="cw-badge cw-badge-brand">{activeWorkspace.role}</span>
                  </>
                )}
              </>
            )}
          </div>

          <div className="flex items-center gap-2">
            {activeChannel && activeChannel.kind !== "DM" && (
              <>
                {!activeChannel.archivedAt && (
                  <div className="hidden sm:block">
                    <Select
                      value=""
                      placeholder="+ Thêm thành viên..."
                      className="w-44"
                      options={(membersQuery.data ?? [])
                        .filter((m) => m.userId !== user?.id)
                        .map((m) => ({
                          value: m.userId,
                          label: m.displayName,
                        }))}
                      onChange={(userId) => {
                        if (userId) {
                          inviteChannelMutation.mutate({
                            channelId: activeChannel.id,
                            userId,
                          });
                        }
                      }}
                    />
                  </div>
                )}

                {canManageInvites && !activeChannel.archivedAt && (
                  <button
                    type="button"
                    onClick={() => archiveChannelMutation.mutate(activeChannel.id)}
                    className="cw-btn cw-btn-secondary cw-btn--sm"
                  >
                    <Archive size={14} />
                    <span className="hidden sm:inline">Lưu trữ</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => leaveChannelMutation.mutate(activeChannel.id)}
                  className="cw-btn cw-btn-ghost cw-btn--sm"
                >
                  <LogOut size={14} />
                  <span className="hidden sm:inline">Rời kênh</span>
                </button>
              </>
            )}

            {user && (
              <div className="flex items-center gap-2 rounded-full border border-[var(--color-border-default)] bg-[var(--color-neutral-50)] py-1 pr-2.5 pl-1">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[var(--color-avatar-bg)] text-[11px] font-bold text-[var(--color-avatar-fg)]">
                  {getInitials(user.displayName)}
                </span>
                <span className="hidden max-w-[120px] truncate text-[13px] font-medium text-[var(--color-text-primary)] sm:inline">
                  {user.displayName}
                </span>
              </div>
            )}
          </div>
        </header>

        {activeChannel && user ? (
          <div className="min-h-0 flex-1">
            <ChatPane
              key={activeChannel.id}
              channel={activeChannel}
              currentUserId={user.id}
              canModerate={canManageInvites}
            />
          </div>
        ) : (
          <main className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
            {feedback && (
              <div
                className={`mb-5 rounded-[8px] border px-3.5 py-2.5 text-[13px] ${
                  feedback.kind === "error"
                    ? "border-[var(--color-danger-soft-border)] bg-[var(--color-danger-soft-bg)] text-[var(--color-danger-soft-fg)]"
                    : "border-[var(--color-success-soft-border)] bg-[var(--color-success-soft-bg)] text-[var(--color-success-soft-fg)]"
                }`}
              >
                {feedback.text}
              </div>
            )}

            <div className="mx-auto max-w-5xl space-y-6">
              <div className="cw-card flex flex-wrap items-center justify-between gap-4 p-4">
                <div>
                  <div className="text-[14px] font-semibold text-[var(--color-text-primary)]">
                    Tham gia Workspace bằng mã mời
                  </div>
                  <p className="text-[12px] text-[var(--color-text-muted)]">
                    Dán mã mời nhận được từ quản trị viên workspace khác
                  </p>
                </div>
                <form onSubmit={handleJoin} className="flex w-full items-center gap-2 sm:w-auto">
                  <input
                    type="text"
                    value={joinToken}
                    onChange={(e) => setJoinToken(e.target.value)}
                    placeholder="Nhập mã lời mời..."
                    className="cw-field cw-field--sm flex-1 sm:w-60"
                  />
                  <button
                    type="submit"
                    disabled={joinMutation.isPending}
                    className="cw-btn cw-btn-primary cw-btn--sm"
                  >
                    <UserPlus size={14} />
                    <span>Tham gia</span>
                  </button>
                </form>
              </div>

              {(showCreate || (!workspacesQuery.isLoading && workspaces.length === 0)) && (
                <form onSubmit={handleCreateWorkspace} className="cw-card max-w-lg space-y-4 p-5">
                  <h2 className="text-[15px] font-semibold text-[var(--color-text-primary)]">
                    Tạo Workspace mới
                  </h2>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-[12px] font-medium text-[var(--color-text-secondary)]">
                        Tên workspace
                      </label>
                      <input
                        type="text"
                        required
                        value={wsName}
                        onChange={(e) => {
                          setWsName(e.target.value);
                          setWsSlug(slugify(e.target.value));
                        }}
                        placeholder="Ví dụ: Engineering"
                        className="cw-field cw-field--sm"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[12px] font-medium text-[var(--color-text-secondary)]">
                        Slug
                      </label>
                      <input
                        type="text"
                        required
                        value={wsSlug}
                        onChange={(e) => setWsSlug(e.target.value)}
                        placeholder="engineering"
                        className="cw-field cw-field--sm font-mono"
                      />
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={createWsMutation.isPending}
                    className="cw-btn cw-btn-primary cw-btn--sm"
                  >
                    <Plus size={15} />
                    <span>{createWsMutation.isPending ? "Đang tạo..." : "Tạo workspace"}</span>
                  </button>
                </form>
              )}

              {activeWorkspace && (
                <div className="grid gap-6 lg:grid-cols-2">
                  <section className="cw-card p-5">
                    <div className="flex items-center justify-between border-b border-[var(--color-border-subtle)] pb-3">
                      <div className="flex items-center gap-2">
                        <Users size={16} className="text-[var(--color-text-muted)]" />
                        <h2 className="text-[15px] font-semibold">
                          Thành viên ({membersQuery.data?.length ?? 0})
                        </h2>
                      </div>
                    </div>

                    <ul className="mt-2 divide-y divide-[var(--color-border-subtle)]">
                      {(membersQuery.data ?? []).map((member) => (
                        <li
                          key={member.userId}
                          className="flex items-center justify-between gap-3 py-3 text-[13px]"
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--color-avatar-bg)] text-[12px] font-bold text-[var(--color-avatar-fg)]">
                              {getInitials(member.displayName)}
                            </span>
                            <div className="min-w-0">
                              <div className="truncate font-medium text-[var(--color-text-primary)]">
                                {member.displayName}
                              </div>
                              <div className="truncate text-[12px] text-[var(--color-text-muted)]">
                                {member.email}
                              </div>
                            </div>
                          </div>
                          {activeWorkspace.role === "OWNER" && member.role !== "OWNER" ? (
                            <Select
                              value={member.role}
                              className="w-28"
                              options={[
                                { value: "MEMBER", label: "MEMBER" },
                                { value: "ADMIN", label: "ADMIN" },
                              ]}
                              onChange={(role) =>
                                roleMutation.mutate({
                                  userId: member.userId,
                                  role: role as "ADMIN" | "MEMBER",
                                })
                              }
                            />
                          ) : (
                            <span
                              className={`cw-badge ${
                                member.role === "OWNER" ? "cw-badge-brand" : "cw-badge-neutral"
                              }`}
                            >
                              {member.role}
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  </section>

                  {canManageInvites && (
                    <section className="cw-card p-5">
                      <div className="flex items-center gap-2 border-b border-[var(--color-border-subtle)] pb-3">
                        <KeyRound size={16} className="text-[var(--color-text-muted)]" />
                        <h2 className="text-[15px] font-semibold">Lời mời tham gia</h2>
                      </div>

                      <div className="mt-4 flex flex-wrap items-end gap-2.5">
                        <div>
                          <label className="mb-1 block text-[12px] font-medium text-[var(--color-text-secondary)]">
                            Vai trò
                          </label>
                          <Select
                            value={inviteRole}
                            className="w-28"
                            options={[
                              { value: "MEMBER", label: "MEMBER" },
                              { value: "ADMIN", label: "ADMIN" },
                            ]}
                            onChange={(val) => setInviteRole(val as "MEMBER" | "ADMIN")}
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[12px] font-medium text-[var(--color-text-secondary)]">
                            Số lượt tối đa
                          </label>
                          <input
                            type="number"
                            min={1}
                            max={1000}
                            value={inviteMaxUses}
                            onChange={(e) => setInviteMaxUses(Number(e.target.value))}
                            className="cw-field cw-field--sm !w-24"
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
                          className="cw-btn cw-btn-submit cw-btn--sm"
                        >
                          <Plus size={14} />
                          <span>Tạo mã mời</span>
                        </button>
                      </div>

                      {createdInvite && (
                        <div className="mt-4 rounded-[8px] border border-[var(--color-success-soft-border)] bg-[var(--color-success-soft-bg)] p-3 text-[12px]">
                          <div className="flex items-center justify-between gap-2 font-medium text-[var(--color-success-soft-fg)]">
                            <span>Mã mời (chỉ hiển thị 1 lần)</span>
                            <button
                              type="button"
                              onClick={() => handleCopyInvite(createdInvite.token)}
                              className="cw-btn cw-btn-secondary !h-7 !px-2 !text-[12px]"
                            >
                              {copiedToken ? <Check size={13} /> : <Copy size={13} />}
                              <span>{copiedToken ? "Đã chép" : "Sao chép"}</span>
                            </button>
                          </div>
                          <code className="mt-2 block break-all rounded-[6px] border border-[var(--color-border-default)] bg-[var(--color-bg-surface)] p-2 text-[12px] text-[var(--color-text-primary)]">
                            {createdInvite.token}
                          </code>
                          <div className="mt-1.5 break-all text-[var(--color-text-muted)]">
                            Link trực tiếp: {window.location.origin}/invite/{createdInvite.token}
                          </div>
                        </div>
                      )}

                      <ul className="mt-4 divide-y divide-[var(--color-border-subtle)] text-[13px]">
                        {(invitesQuery.data ?? []).map((inv) => (
                          <li key={inv.id} className="flex items-center justify-between py-2.5">
                            <div className="flex items-center gap-2">
                              <span className="cw-badge cw-badge-neutral">{inv.role}</span>
                              <span className="font-mono text-[12px] text-[var(--color-text-muted)]">
                                {inv.usedCount}/{inv.maxUses} lượt
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => revokeInviteMutation.mutate(inv.id)}
                              className="cw-btn cw-btn-danger-soft !h-7 !px-2.5 !text-[12px]"
                            >
                              <Trash2 size={13} />
                              <span>Thu hồi</span>
                            </button>
                          </li>
                        ))}
                        {(invitesQuery.data ?? []).length === 0 && (
                          <li className="py-3 text-[12px] text-[var(--color-text-muted)]">
                            Chưa có lời mời nào đang hoạt động
                          </li>
                        )}
                      </ul>
                    </section>
                  )}
                </div>
              )}
            </div>
          </main>
        )}
      </div>
    </div>
  );
}
