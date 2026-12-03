import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Archive,
  AtSign,
  Bell,
  BellOff,
  BellRing,
  Check,
  Copy,
  Ellipsis,
  Hash,
  KeyRound,
  Lock,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  Plus,
  SlidersHorizontal,
  Sun,
  Timer,
  Trash2,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { getApiErrorMessage } from "../../shared/api/httpClient";
import { useTheme } from "../../shared/hooks/useTheme";
import { Select } from "../../shared/ui/Select";
import { useToast } from "../../shared/ui/Toast";
import {
  setRealtimeIdle,
  subscribeChannelEvents,
  subscribeWorkspacePresence,
} from "../../shared/ws/stompClient";
import { useAuth } from "../auth/AuthContext";
import {
  archiveChannel,
  fetchChannels,
  fetchMyPresence,
  fetchWorkspacePresence,
  inviteToChannel,
  joinChannel,
  leaveChannel,
  updateChannelNotifications,
  updateChannelSettings,
  type ChannelSummary,
  type NotificationLevel,
  type PresenceResponse,
  type UserPresence,
} from "../channel/channelApi";
import { ChannelSidebar } from "../channel/ChannelSidebar";
import { ChatPane } from "../chat/ChatPane";
import {
  getPresenceDotClass,
  getPresenceLabel,
  PresenceStatusMenu,
} from "./PresenceStatusMenu";
import { QuickSwitcherModal } from "./QuickSwitcherModal";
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

const IDLE_TIMEOUT_MS = 5 * 60 * 1000;

export function WorkspaceShell() {
  const { user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const toast = useToast();
  const queryClient = useQueryClient();

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedChannelId, setSelectedChannelId] = useState<string | null>(null);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [quickSwitcherOpen, setQuickSwitcherOpen] = useState(false);
  const [headerPopover, setHeaderPopover] = useState<"invite" | "menu" | null>(null);
  const headerActionsRef = useRef<HTMLDivElement>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [wsName, setWsName] = useState("");
  const [wsSlug, setWsSlug] = useState("");
  const [joinToken, setJoinToken] = useState("");
  const [createdInvite, setCreatedInvite] = useState<CreatedInviteResponse | null>(null);
  const [copiedToken, setCopiedToken] = useState(false);
  const [inviteRole, setInviteRole] = useState<"MEMBER" | "ADMIN">("MEMBER");
  const [inviteMaxUses, setInviteMaxUses] = useState(5);

  // Channel settings modal state (category, topic, slowmode)
  const [showChannelSettings, setShowChannelSettings] = useState(false);
  const [editCategory, setEditCategory] = useState("");
  const [editTopic, setEditTopic] = useState("");
  const [editSlowmode, setEditSlowmode] = useState("0");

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

  const presenceQuery = useQuery({
    queryKey: ["workspace-presence", activeId],
    queryFn: () => fetchWorkspacePresence(activeId!),
    enabled: Boolean(activeId),
  });

  const myPresenceQuery = useQuery({
    queryKey: ["my-presence"],
    queryFn: fetchMyPresence,
    enabled: Boolean(user),
  });

  const presences = useMemo(() => {
    const map = new Map<string, UserPresence>();
    for (const p of presenceQuery.data?.presences ?? []) {
      map.set(p.userId, p);
    }
    return map;
  }, [presenceQuery.data]);

  const channels = useMemo(() => channelsQuery.data ?? [], [channelsQuery.data]);
  const activeChannel =
    channels.find((c) => c.id === selectedChannelId && c.joined) ?? null;
  const joinedChannelIdsKey = channels
    .filter((c) => c.joined)
    .map((c) => c.id)
    .join(",");

  // Global Ctrl+K / Cmd+K Quick Switcher shortcut
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setQuickSwitcherOpen((prev) => !prev);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  useEffect(() => {
    if (!headerPopover) return;
    function handleOutside(e: MouseEvent) {
      if (headerActionsRef.current && !headerActionsRef.current.contains(e.target as Node)) {
        setHeaderPopover(null);
      }
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === "Escape") setHeaderPopover(null);
    }
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, [headerPopover]);

  // Auto-IDLE detection after 5 minutes of user inactivity
  useEffect(() => {
    let idleTimer: number | null = null;
    let currentlyIdle = false;

    const resetTimer = () => {
      if (currentlyIdle) {
        currentlyIdle = false;
        setRealtimeIdle(false);
      }
      if (idleTimer !== null) {
        window.clearTimeout(idleTimer);
      }
      idleTimer = window.setTimeout(() => {
        currentlyIdle = true;
        setRealtimeIdle(true);
      }, IDLE_TIMEOUT_MS);
    };

    resetTimer();
    const events: (keyof WindowEventMap)[] = ["mousemove", "keydown", "mousedown", "touchstart"];
    for (const ev of events) {
      window.addEventListener(ev, resetTimer, { passive: true });
    }
    return () => {
      if (idleTimer !== null) window.clearTimeout(idleTimer);
      for (const ev of events) {
        window.removeEventListener(ev, resetTimer);
      }
      setRealtimeIdle(false);
    };
  }, []);

  // Live workspace rich presence updates
  useEffect(() => {
    if (!activeId) return;
    return subscribeWorkspacePresence(activeId, (event) => {
      queryClient.setQueryData<PresenceResponse>(
        ["workspace-presence", activeId],
        (prev) => {
          const onlineSet = new Set(prev?.onlineUserIds ?? []);
          const map = new Map<string, UserPresence>();
          for (const p of prev?.presences ?? []) {
            map.set(p.userId, p);
          }

          if (event.online) {
            onlineSet.add(event.userId);
            map.set(event.userId, {
              userId: event.userId,
              status: event.status ?? "ONLINE",
              customEmoji: event.customEmoji ?? null,
              customText: event.customText ?? null,
              customExpiresAt: event.customExpiresAt ?? null,
            });
          } else {
            onlineSet.delete(event.userId);
            map.delete(event.userId);
          }

          return {
            onlineUserIds: Array.from(onlineSet),
            presences: Array.from(map.values()),
          };
        },
      );
    });
  }, [activeId, queryClient]);

  // Increment unread count in sidebar when non-active joined channels receive new messages
  useEffect(() => {
    if (!activeId || !joinedChannelIdsKey || !user) return;
    const channelIds = joinedChannelIdsKey.split(",");
    const unsubs = channelIds
      .filter((id) => id !== selectedChannelId)
      .map((channelId) =>
        subscribeChannelEvents(channelId, (event) => {
          if (event.kind !== "CREATED" || event.message.senderId === user.id) return;
          queryClient.setQueryData<ChannelSummary[]>(["channels", activeId], (prev) =>
            prev?.map((ch) =>
              ch.id === channelId
                ? {
                    ...ch,
                    lastSeq: Math.max(ch.lastSeq, event.message.seq),
                    unreadCount: ch.unreadCount + 1,
                  }
                : ch,
            ),
          );
        }),
      );
    return () => {
      for (const unsub of unsubs) unsub();
    };
  }, [activeId, joinedChannelIdsKey, selectedChannelId, user, queryClient]);

  const createWsMutation = useMutation({
    mutationFn: createWorkspace,
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ["workspaces"] });
      setSelectedId(created.id);
      setSelectedChannelId(null);
      setWsName("");
      setWsSlug("");
      setShowCreate(false);
      toast.success(`Đã tạo workspace ${created.name}`);
    },
    onError: (err) => toast.error(getApiErrorMessage(err, "Tạo workspace thất bại")),
  });

  const joinMutation = useMutation({
    mutationFn: acceptInvite,
    onSuccess: (joined) => {
      queryClient.invalidateQueries({ queryKey: ["workspaces"] });
      setSelectedId(joined.id);
      setSelectedChannelId(null);
      setJoinToken("");
      toast.success(`Đã tham gia workspace ${joined.name}`);
    },
    onError: (err) => toast.error(getApiErrorMessage(err, "Không thể tham gia")),
  });

  const createInviteMutation = useMutation({
    mutationFn: (payload: { role: "ADMIN" | "MEMBER"; maxUses: number; expiresInHours: number }) =>
      createInvite(activeId!, payload),
    onSuccess: (res) => {
      setCreatedInvite(res);
      setCopiedToken(false);
      queryClient.invalidateQueries({ queryKey: ["workspace-invites", activeId] });
    },
    onError: (err) => toast.error(getApiErrorMessage(err, "Tạo lời mời thất bại")),
  });

  const revokeInviteMutation = useMutation({
    mutationFn: (inviteId: string) => revokeInvite(activeId!, inviteId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["workspace-invites", activeId] });
      toast.success("Đã thu hồi lời mời");
    },
    onError: (err) => toast.error(getApiErrorMessage(err, "Thu hồi lời mời thất bại")),
  });

  const roleMutation = useMutation({
    mutationFn: ({ userId, role }: { userId: string; role: "ADMIN" | "MEMBER" }) =>
      updateMemberRole(activeId!, userId, role),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["workspace-members", activeId] });
    },
    onError: (err) => toast.error(getApiErrorMessage(err, "Cập nhật vai trò thất bại")),
  });

  const inviteChannelMutation = useMutation({
    mutationFn: ({ channelId, userId }: { channelId: string; userId: string }) =>
      inviteToChannel(channelId, userId),
    onSuccess: () => toast.success("Đã thêm thành viên vào kênh"),
    onError: (err) => toast.error(getApiErrorMessage(err, "Không thể mời vào kênh")),
  });

  const leaveChannelMutation = useMutation({
    mutationFn: leaveChannel,
    onSuccess: () => {
      setSelectedChannelId(null);
      queryClient.invalidateQueries({ queryKey: ["channels", activeId] });
    },
    onError: (err) => toast.error(getApiErrorMessage(err, "Không thể rời kênh")),
  });

  const archiveChannelMutation = useMutation({
    mutationFn: archiveChannel,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["channels", activeId] });
      toast.success("Đã lưu trữ kênh");
    },
    onError: (err) => toast.error(getApiErrorMessage(err, "Không thể lưu trữ kênh")),
  });

  const updateSettingsMutation = useMutation({
    mutationFn: ({
      channelId,
      payload,
    }: {
      channelId: string;
      payload: { category?: string; topic?: string; slowmodeSeconds?: number };
    }) => updateChannelSettings(channelId, payload),
    onSuccess: (updated) => {
      queryClient.setQueryData<ChannelSummary[]>(["channels", activeId], (prev) =>
        prev?.map((ch) => (ch.id === updated.id ? updated : ch)),
      );
      setShowChannelSettings(false);
      toast.success("Đã lưu cài đặt kênh");
    },
    onError: (err) => toast.error(getApiErrorMessage(err, "Không thể lưu cài đặt kênh")),
  });

  const notificationLevelMutation = useMutation({
    mutationFn: ({ channelId, level }: { channelId: string; level: NotificationLevel }) =>
      updateChannelNotifications(channelId, level),
    onSuccess: (updated) => {
      queryClient.setQueryData<ChannelSummary[]>(["channels", activeId], (prev) =>
        prev?.map((ch) => (ch.id === updated.id ? updated : ch)),
      );
      const label =
        updated.notificationLevel === "ALL"
          ? "Nhận mọi thông báo"
          : updated.notificationLevel === "MENTIONS_ONLY"
            ? "Chỉ khi @mention"
            : "Đã tắt thông báo kênh";
      toast.success(label);
    },
    onError: (err) => toast.error(getApiErrorMessage(err, "Không thể cập nhật thông báo")),
  });

  const quickJoinChannelMutation = useMutation({
    mutationFn: joinChannel,
    onSuccess: (joined) => {
      queryClient.invalidateQueries({ queryKey: ["channels", activeId] });
      setSelectedChannelId(joined.id);
    },
    onError: (err) => toast.error(getApiErrorMessage(err, "Không thể tham gia kênh")),
  });

  function openChannelSettings() {
    if (!activeChannel) return;
    setEditCategory(activeChannel.category ?? "");
    setEditTopic(activeChannel.topic ?? "");
    setEditSlowmode(String(activeChannel.slowmodeSeconds ?? 0));
    setShowChannelSettings(true);
  }

  function handleSaveChannelSettings(e: FormEvent) {
    e.preventDefault();
    if (!activeChannel) return;
    updateSettingsMutation.mutate({
      channelId: activeChannel.id,
      payload: {
        category: editCategory.trim(),
        topic: editTopic.trim(),
        slowmodeSeconds: Number(editSlowmode) || 0,
      },
    });
  }

  function handleCycleNotificationLevel() {
    if (!activeChannel) return;
    const order: NotificationLevel[] = ["ALL", "MENTIONS_ONLY", "NONE"];
    const nextIdx = (order.indexOf(activeChannel.notificationLevel) + 1) % order.length;
    notificationLevelMutation.mutate({
      channelId: activeChannel.id,
      level: order[nextIdx],
    });
  }

  function handleCreateWorkspace(e: FormEvent) {
    e.preventDefault();
    const name = wsName.trim();
    const slug = wsSlug.trim() || slugify(name);
    if (!name) {
      toast.error("Tên workspace không được trống");
      return;
    }
    if (name.length > 80) {
      toast.error("Tên workspace tối đa 80 ký tự");
      return;
    }
    if (!slug) {
      toast.error("Slug không được trống");
      return;
    }
    if (slug.length < 2 || slug.length > 50) {
      toast.error("Slug từ 2 đến 50 ký tự");
      return;
    }
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
      toast.error("Slug chỉ gồm chữ thường, số và dấu gạch ngang");
      return;
    }
    createWsMutation.mutate({ name, slug });
  }

  function handleJoin(e: FormEvent) {
    e.preventDefault();
    const token = joinToken.trim();
    if (!token) {
      toast.error("Vui lòng nhập mã lời mời");
      return;
    }
    joinMutation.mutate(token);
  }

  function handleCreateInvite() {
    if (!Number.isInteger(inviteMaxUses) || inviteMaxUses < 1 || inviteMaxUses > 1000) {
      toast.error("Số lượt tối đa phải từ 1 đến 1000");
      return;
    }
    createInviteMutation.mutate({
      role: inviteRole,
      maxUses: inviteMaxUses,
      expiresInHours: 48,
    });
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
                setHeaderPopover(null);
                setCreatedInvite(null);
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
          presences={presences}
          activeChannelId={activeChannel?.id ?? null}
          onSelectChannel={(id) => {
            setSelectedChannelId(id);
            setShowChannelSettings(false);
            setHeaderPopover(null);
            setMobileNavOpen(false);
          }}
          onOpenQuickSwitcher={() => setQuickSwitcherOpen(true)}
          footer={
            <PresenceStatusMenu
              myPresence={myPresenceQuery.data}
              displayName={user.displayName}
              initials={getInitials(user.displayName)}
              workspaceId={activeId}
              placement="top"
            />
          }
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
              aria-expanded={mobileNavOpen}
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
                <h1 className="shrink-0 truncate text-[15px] font-semibold text-[var(--color-text-primary)]">
                  {activeChannel.kind === "DM"
                    ? activeChannel.dmPeer?.displayName ?? "DM"
                    : activeChannel.name}
                </h1>
                {activeChannel.topic && (
                  <>
                    <span className="hidden h-4 w-px bg-[var(--color-border-default)] lg:inline-block" />
                    <span
                      title={activeChannel.topic}
                      className="hidden min-w-0 truncate text-[12.5px] text-[var(--color-text-muted)] lg:inline"
                    >
                      {activeChannel.topic}
                    </span>
                  </>
                )}
                {activeChannel.slowmodeSeconds > 0 && (
                  <span
                    title={`Chế độ chậm: ${activeChannel.slowmodeSeconds}s`}
                    className="cw-badge cw-badge-neutral hidden shrink-0 sm:inline-flex"
                  >
                    <Timer size={11} />
                    <span>{activeChannel.slowmodeSeconds}s</span>
                  </span>
                )}
                {activeChannel.archivedAt && (
                  <span className="cw-badge cw-badge-warn shrink-0">Đã lưu trữ</span>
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

          <div ref={headerActionsRef} className="flex shrink-0 items-center gap-1">
            {activeChannel && (() => {
              const notificationTitle =
                activeChannel.notificationLevel === "ALL"
                  ? "Thông báo: Tất cả (bấm để đổi)"
                  : activeChannel.notificationLevel === "MENTIONS_ONLY"
                    ? "Thông báo: Chỉ @mention (bấm để đổi)"
                    : "Thông báo: Đã tắt (bấm để đổi)";
              const invitableMembers = (membersQuery.data ?? []).filter(
                (m) => m.userId !== user?.id,
              );

              return (
                <>
                  <button
                    type="button"
                    onClick={handleCycleNotificationLevel}
                    disabled={notificationLevelMutation.isPending}
                    aria-label={notificationTitle}
                    title={notificationTitle}
                    className="cw-btn cw-btn-ghost cw-btn--icon !h-8 !w-8"
                  >
                    {activeChannel.notificationLevel === "ALL" ? (
                      <Bell size={15} />
                    ) : activeChannel.notificationLevel === "MENTIONS_ONLY" ? (
                      <BellRing size={15} className="text-[var(--color-action-primary)]" />
                    ) : (
                      <BellOff size={15} className="text-[var(--color-text-muted)]" />
                    )}
                  </button>

                  {activeChannel.kind !== "DM" && !activeChannel.archivedAt && (
                    <div className="relative">
                      <button
                        type="button"
                        onClick={() =>
                          setHeaderPopover((v) => (v === "invite" ? null : "invite"))
                        }
                        disabled={inviteChannelMutation.isPending}
                        aria-haspopup="menu"
                        aria-expanded={headerPopover === "invite"}
                        aria-label="Thêm thành viên vào kênh"
                        title="Thêm thành viên vào kênh"
                        className="cw-btn cw-btn-ghost cw-btn--icon !h-8 !w-8"
                      >
                        <UserPlus size={15} />
                      </button>

                      {headerPopover === "invite" && (
                        <div
                          role="menu"
                          className="cw-card absolute top-full right-0 z-50 mt-1.5 max-h-64 w-56 overflow-y-auto p-1"
                        >
                          <div className="px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
                            Thêm vào kênh
                          </div>
                          {invitableMembers.length === 0 ? (
                            <div className="px-2.5 py-2 text-[12px] text-[var(--color-text-muted)]">
                              Chưa có thành viên khác
                            </div>
                          ) : (
                            invitableMembers.map((member) => (
                              <button
                                key={member.userId}
                                type="button"
                                role="menuitem"
                                disabled={inviteChannelMutation.isPending}
                                onClick={() => {
                                  setHeaderPopover(null);
                                  inviteChannelMutation.mutate({
                                    channelId: activeChannel.id,
                                    userId: member.userId,
                                  });
                                }}
                                className="cw-menu-item px-2.5 py-1.5 text-[13px] font-medium"
                              >
                                <span className="truncate">{member.displayName}</span>
                              </button>
                            ))
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {activeChannel.kind !== "DM" && (
                    <div className="relative">
                      <button
                        type="button"
                        onClick={() =>
                          setHeaderPopover((v) => (v === "menu" ? null : "menu"))
                        }
                        aria-haspopup="menu"
                        aria-expanded={headerPopover === "menu"}
                        aria-label="Tùy chọn kênh"
                        title="Tùy chọn kênh"
                        className="cw-btn cw-btn-ghost cw-btn--icon !h-8 !w-8"
                      >
                        <Ellipsis size={16} />
                      </button>

                      {headerPopover === "menu" && (
                        <div
                          role="menu"
                          className="cw-card absolute top-full right-0 z-50 mt-1.5 w-48 p-1"
                        >
                          {canManageInvites && !activeChannel.archivedAt && (
                            <>
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setHeaderPopover(null);
                                  openChannelSettings();
                                }}
                                className="cw-menu-item px-2.5 py-1.5 text-[13px] font-medium"
                              >
                                <span className="flex items-center gap-2">
                                  <SlidersHorizontal size={14} className="shrink-0" />
                                  <span>Cài đặt kênh</span>
                                </span>
                              </button>

                              <div className="my-1 h-px bg-[var(--color-border-subtle)]" />

                              <button
                                type="button"
                                role="menuitem"
                                disabled={archiveChannelMutation.isPending}
                                onClick={() => {
                                  setHeaderPopover(null);
                                  archiveChannelMutation.mutate(activeChannel.id);
                                }}
                                className="cw-menu-item px-2.5 py-1.5 text-[13px] font-medium hover:!bg-[var(--color-warn-soft-bg)] hover:!text-[var(--color-warn-soft-fg)]"
                              >
                                <span className="flex items-center gap-2">
                                  <Archive size={14} className="shrink-0" />
                                  <span>Lưu trữ kênh</span>
                                </span>
                              </button>
                            </>
                          )}

                          <button
                            type="button"
                            role="menuitem"
                            disabled={leaveChannelMutation.isPending}
                            onClick={() => {
                              setHeaderPopover(null);
                              leaveChannelMutation.mutate(activeChannel.id);
                            }}
                            className="cw-menu-item px-2.5 py-1.5 text-[13px] font-medium !text-[var(--color-danger)] hover:!bg-[var(--color-danger-soft-bg)] hover:!text-[var(--color-danger)]"
                          >
                            <span className="flex items-center gap-2">
                              <LogOut size={14} className="shrink-0" />
                              <span>Rời kênh</span>
                            </span>
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </>
              );
            })()}

            {!activeWorkspace && user && (
              <PresenceStatusMenu
                myPresence={myPresenceQuery.data}
                displayName={user.displayName}
                initials={getInitials(user.displayName)}
                workspaceId={activeId}
              />
            )}
          </div>
        </header>

        {activeChannel && user ? (
          <div className="min-h-0 flex-1">
            <ChatPane
              key={activeChannel.id}
              channel={activeChannel}
              currentUserId={user.id}
              currentUserDisplayName={user.displayName}
              canModerate={canManageInvites}
              members={membersQuery.data ?? []}
              channels={channels}
              presences={presences}
            />
          </div>
        ) : (
          <main className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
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
                <form
                  onSubmit={handleJoin}
                  noValidate
                  className="flex w-full items-center gap-2 sm:w-auto"
                >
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
                <form
                  onSubmit={handleCreateWorkspace}
                  noValidate
                  className="cw-card max-w-lg space-y-4 p-5"
                >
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
                      {(membersQuery.data ?? []).map((member) => {
                        const mp = presences.get(member.userId);
                        const status = mp?.status ?? "OFFLINE";
                        return (
                          <li
                            key={member.userId}
                            className="flex items-center justify-between gap-3 py-3 text-[13px]"
                          >
                            <div className="flex min-w-0 items-center gap-2.5">
                              <span className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--color-avatar-bg)] text-[12px] font-bold text-[var(--color-avatar-fg)]">
                                {getInitials(member.displayName)}
                                <span
                                  title={getPresenceLabel(status)}
                                  className={`absolute right-0 bottom-0 h-2.5 w-2.5 rounded-full ring-2 ring-[var(--color-bg-surface)] ${getPresenceDotClass(
                                    status,
                                  )}`}
                                />
                              </span>
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 truncate font-medium text-[var(--color-text-primary)]">
                                  <span className="truncate">{member.displayName}</span>
                                  {mp?.customEmoji && <span>{mp.customEmoji}</span>}
                                </div>
                                <div className="truncate text-[12px] text-[var(--color-text-muted)]">
                                  {mp?.customText ? mp.customText : member.email}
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
                        );
                      })}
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
                            onChange={(val) => setInviteRole(val as "ADMIN" | "MEMBER")}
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
                          onClick={handleCreateInvite}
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

      {showChannelSettings && activeChannel && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setShowChannelSettings(false);
          }}
        >
          <form
            onSubmit={handleSaveChannelSettings}
            className="cw-card w-full max-w-md space-y-4 p-5"
          >
            <div className="flex items-center justify-between border-b border-[var(--color-border-subtle)] pb-3">
              <h2 className="text-[15px] font-semibold text-[var(--color-text-primary)]">
                Cài đặt kênh #{activeChannel.name}
              </h2>
              <button
                type="button"
                onClick={() => setShowChannelSettings(false)}
                className="cw-btn cw-btn-ghost !h-7 !w-7 !p-0"
              >
                <X size={15} />
              </button>
            </div>

            <div>
              <label className="mb-1 block text-[12px] font-medium text-[var(--color-text-secondary)]">
                Danh mục (Category)
              </label>
              <input
                type="text"
                maxLength={50}
                value={editCategory}
                onChange={(e) => setEditCategory(e.target.value)}
                placeholder="Ví dụ: Kỹ thuật, Thông báo... (để trống nếu không nhóm)"
                className="cw-field cw-field--sm"
              />
            </div>

            <div>
              <label className="mb-1 block text-[12px] font-medium text-[var(--color-text-secondary)]">
                Mô tả kênh (Topic)
              </label>
              <input
                type="text"
                maxLength={200}
                value={editTopic}
                onChange={(e) => setEditTopic(e.target.value)}
                placeholder="Chủ đề trao đổi chính của kênh..."
                className="cw-field cw-field--sm"
              />
            </div>

            <div>
              <label className="mb-1 block text-[12px] font-medium text-[var(--color-text-secondary)]">
                Chế độ chậm (Slowmode)
              </label>
              <Select
                value={editSlowmode}
                onChange={setEditSlowmode}
                options={[
                  { value: "0", label: "Tắt (không giới hạn)" },
                  { value: "5", label: "5 giây / tin nhắn" },
                  { value: "10", label: "10 giây / tin nhắn" },
                  { value: "30", label: "30 giây / tin nhắn" },
                  { value: "60", label: "1 phút / tin nhắn" },
                  { value: "300", label: "5 phút / tin nhắn" },
                  { value: "900", label: "15 phút / tin nhắn" },
                ]}
              />
              <p className="mt-1 text-[11px] text-[var(--color-text-muted)]">
                Áp dụng cho thành viên thường; OWNER và ADMIN được miễn.
              </p>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowChannelSettings(false)}
                className="cw-btn cw-btn-secondary cw-btn--sm"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={updateSettingsMutation.isPending}
                className="cw-btn cw-btn-primary cw-btn--sm"
              >
                {updateSettingsMutation.isPending ? "Đang lưu..." : "Lưu thay đổi"}
              </button>
            </div>
          </form>
        </div>
      )}

      <QuickSwitcherModal
        open={quickSwitcherOpen}
        onClose={() => setQuickSwitcherOpen(false)}
        workspaces={workspaces}
        activeWorkspaceId={activeId}
        channels={channels}
        presences={presences}
        onSelectChannel={(ch) => {
          setHeaderPopover(null);
          if (ch.joined) {
            setSelectedChannelId(ch.id);
          } else {
            quickJoinChannelMutation.mutate(ch.id);
          }
        }}
        onSelectWorkspace={(wsId) => {
          setHeaderPopover(null);
          setSelectedId(wsId);
          setSelectedChannelId(null);
          setCreatedInvite(null);
        }}
      />
    </div>
  );
}
