import {
  AlertTriangle,
  ArrowRight,
  Building2,
  Calendar,
  Check,
  Clock,
  Copy,
  Crown,
  Hash,
  KeyRound,
  Link2,
  Lock,
  MessageSquare,
  Plus,
  Search,
  Shield,
  Sparkles,
  Timer,
  Trash2,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { useEffect, useId, useMemo, useState, type FormEvent } from "react";
import { Select } from "../../shared/ui/Select";
import type { ChannelSummary, UserPresence } from "../channel/channelApi";
import {
  CreateWorkspaceForm,
  JoinWorkspaceForm,
  type WorkspaceModalTab,
} from "./CreateOrJoinWorkspaceModal";
import { getPresenceDotClass, getPresenceLabel } from "./PresenceStatusMenu";
import type {
  CreatedInviteResponse,
  InviteSummary,
  MemberSummary,
  WorkspaceSummary,
} from "./workspaceApi";
import {
  formatExpiryStatus,
  formatShortDate,
  getInitials,
  getRoleLabel,
} from "./workspaceUtils";

interface WorkspaceOverviewPageProps {
  currentUserId: string;
  currentUserDisplayName: string;
  workspaces: WorkspaceSummary[];
  isLoadingWorkspaces: boolean;
  activeWorkspace: WorkspaceSummary | null;
  members: MemberSummary[];
  channels: ChannelSummary[];
  invites: InviteSummary[];
  presences: Map<string, UserPresence>;
  canManageInvites: boolean;
  createdInvite: CreatedInviteResponse | null;
  isCreatingWorkspace: boolean;
  isJoiningWorkspace: boolean;
  isCreatingInvite: boolean;
  isRevokingInvite: boolean;
  isDeletingWorkspace: boolean;
  isJoiningChannel: boolean;
  isOpeningDm: boolean;
  onOpenWorkspaceModal: (tab: WorkspaceModalTab) => void;
  onCreateWorkspace: (payload: { name: string; slug: string }) => Promise<unknown>;
  onJoinWorkspace: (token: string) => Promise<unknown>;
  onSelectWorkspace: (workspaceId: string) => void;
  onSelectChannel: (channelId: string) => void;
  onJoinChannel: (channelId: string) => void;
  onStartDm: (userId: string) => void;
  onUpdateMemberRole: (userId: string, role: "ADMIN" | "MEMBER") => void;
  onCreateInvite: (payload: {
    role: "ADMIN" | "MEMBER";
    maxUses: number;
    expiresInHours: number;
  }) => void;
  onDismissCreatedInvite: () => void;
  onRevokeInvite: (inviteId: string) => void;
  onDeleteWorkspace: (workspaceId: string) => Promise<unknown>;
}

const EXPIRY_OPTIONS = [
  { value: "24", label: "24 giờ" },
  { value: "48", label: "48 giờ" },
  { value: "168", label: "7 ngày" },
  { value: "720", label: "30 ngày" },
];

export function WorkspaceOverviewPage({
  currentUserId,
  currentUserDisplayName,
  workspaces,
  isLoadingWorkspaces,
  activeWorkspace,
  members,
  channels,
  invites,
  presences,
  canManageInvites,
  createdInvite,
  isCreatingWorkspace,
  isJoiningWorkspace,
  isCreatingInvite,
  isRevokingInvite,
  isDeletingWorkspace,
  isJoiningChannel,
  isOpeningDm,
  onOpenWorkspaceModal,
  onCreateWorkspace,
  onJoinWorkspace,
  onSelectWorkspace,
  onSelectChannel,
  onJoinChannel,
  onStartDm,
  onUpdateMemberRole,
  onCreateInvite,
  onDismissCreatedInvite,
  onRevokeInvite,
  onDeleteWorkspace,
}: WorkspaceOverviewPageProps) {
  const [memberSearch, setMemberSearch] = useState("");
  const [showAllChannels, setShowAllChannels] = useState(false);

  const [inviteRole, setInviteRole] = useState<"MEMBER" | "ADMIN">("MEMBER");
  const [inviteMaxUses, setInviteMaxUses] = useState("5");
  const [inviteExpiryHours, setInviteExpiryHours] = useState("48");
  const [inviteValidationError, setInviteValidationError] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<"token" | "link" | null>(null);

  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deleteConfirmSlug, setDeleteConfirmSlug] = useState("");

  const deleteModalTitleId = useId();

  useEffect(() => {
    if (!showDeleteModal) return;
    function handleKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        setShowDeleteModal(false);
        setDeleteConfirmSlug("");
      }
    }
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [showDeleteModal]);

  const nonDmChannels = useMemo(
    () =>
      channels
        .filter((c) => c.kind !== "DM" && (c.joined || c.kind === "PUBLIC"))
        .sort((a, b) => {
          if (a.joined !== b.joined) return a.joined ? -1 : 1;
          if (a.unreadCount !== b.unreadCount) return b.unreadCount - a.unreadCount;
          return (a.name ?? "").localeCompare(b.name ?? "", "vi");
        }),
    [channels],
  );

  const joinedNonDmCount = useMemo(
    () => nonDmChannels.filter((c) => c.joined).length,
    [nonDmChannels],
  );

  const dmChannels = useMemo(() => channels.filter((c) => c.kind === "DM"), [channels]);

  const totalUnread = useMemo(
    () => channels.reduce((sum, ch) => sum + (ch.joined ? ch.unreadCount : 0), 0),
    [channels],
  );

  const onlineCount = useMemo(() => {
    let count = 0;
    for (const member of members) {
      const status = presences.get(member.userId)?.status ?? "OFFLINE";
      if (status !== "OFFLINE" && status !== "INVISIBLE") {
        count += 1;
      }
    }
    return count;
  }, [members, presences]);

  const filteredMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    if (!q) return members;
    return members.filter(
      (m) =>
        m.displayName.toLowerCase().includes(q) ||
        m.email.toLowerCase().includes(q) ||
        m.role.toLowerCase().includes(q),
    );
  }, [members, memberSearch]);

  const visibleChannels = showAllChannels ? nonDmChannels : nonDmChannels.slice(0, 6);

  function handleCopyText(kind: "token" | "link", text: string) {
    navigator.clipboard?.writeText(text);
    setCopiedField(kind);
    window.setTimeout(() => {
      setCopiedField((curr) => (curr === kind ? null : curr));
    }, 1800);
  }

  function handleSubmitInvite(e: FormEvent) {
    e.preventDefault();
    const parsedUses = Number(inviteMaxUses);
    if (!Number.isInteger(parsedUses) || parsedUses < 1 || parsedUses > 1000) {
      setInviteValidationError("Số lượt tối đa phải là số nguyên từ 1 đến 1000");
      return;
    }
    setInviteValidationError(null);
    onCreateInvite({
      role: inviteRole,
      maxUses: parsedUses,
      expiresInHours: Number(inviteExpiryHours) || 48,
    });
  }

  async function handleConfirmDelete(e: FormEvent) {
    e.preventDefault();
    if (!activeWorkspace || deleteConfirmSlug.trim() !== activeWorkspace.slug) return;
    try {
      await onDeleteWorkspace(activeWorkspace.id);
      setShowDeleteModal(false);
      setDeleteConfirmSlug("");
    } catch {
      // Error toast is already surfaced by mutation onError
    }
  }

  if (isLoadingWorkspaces && !activeWorkspace) {
    return (
      <main className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
        <div className="mx-auto max-w-5xl space-y-5">
          <div className="cw-card h-40 animate-pulse bg-[var(--color-bg-surface)] p-6" />
          <div className="grid gap-5 lg:grid-cols-12">
            <div className="cw-card h-64 animate-pulse lg:col-span-7" />
            <div className="cw-card h-64 animate-pulse lg:col-span-5" />
          </div>
        </div>
      </main>
    );
  }

  if (!activeWorkspace) {
    return (
      <main className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-8">
        <div className="mx-auto max-w-4xl space-y-6 py-2 sm:py-6">
          <div className="text-center">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-[12px] bg-[var(--color-brand-soft)] text-[var(--color-brand-soft-fg)]">
              <Sparkles size={22} />
            </div>
            <h2 className="text-[22px] font-semibold tracking-tight text-[var(--color-text-primary)]">
              Chào mừng {currentUserDisplayName} đến với Chat-Well
            </h2>
            <p className="mx-auto mt-1.5 max-w-xl text-[13.5px] text-[var(--color-text-muted)]">
              Workspace là không gian làm việc riêng chứa các kênh trò chuyện và thành viên của đội
              nhóm. Tạo mới hoặc tham gia bằng mã mời để bắt đầu.
            </p>
          </div>

          <div className="grid gap-5 md:grid-cols-2">
            <section className="cw-card flex flex-col p-5 sm:p-6">
              <div className="mb-4 flex items-center gap-3 border-b border-[var(--color-border-subtle)] pb-3.5">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-[var(--color-brand-soft)] text-[var(--color-brand-soft-fg)]">
                  <Building2 size={18} />
                </span>
                <div>
                  <h3 className="text-[15.5px] font-semibold text-[var(--color-text-primary)]">
                    Tạo Workspace mới
                  </h3>
                  <p className="text-[12px] text-[var(--color-text-muted)]">
                    Bạn sẽ trở thành chủ sở hữu (OWNER) và có thể mời đồng đội
                  </p>
                </div>
              </div>
              <CreateWorkspaceForm
                isPending={isCreatingWorkspace}
                onSubmit={onCreateWorkspace}
                autoFocus
              />
            </section>

            <section className="cw-card flex flex-col p-5 sm:p-6">
              <div className="mb-4 flex items-center gap-3 border-b border-[var(--color-border-subtle)] pb-3.5">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-[var(--color-neutral-100)] text-[var(--color-text-secondary)]">
                  <UserPlus size={18} />
                </span>
                <div>
                  <h3 className="text-[15.5px] font-semibold text-[var(--color-text-primary)]">
                    Tham gia bằng mã mời
                  </h3>
                  <p className="text-[12px] text-[var(--color-text-muted)]">
                    Đã nhận được mã hoặc link mời từ đồng nghiệp? Dán vào đây
                  </p>
                </div>
              </div>
              <JoinWorkspaceForm isPending={isJoiningWorkspace} onSubmit={onJoinWorkspace} />
            </section>
          </div>
        </div>
      </main>
    );
  }

  const createdDateText = formatShortDate(activeWorkspace.createdAt);

  return (
    <main className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
      <div className="mx-auto max-w-5xl space-y-5">
        {/* Hero Overview Banner + Integrated Quick Stats */}
        <section className="cw-card overflow-hidden">
          <div className="flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-center sm:p-6">
            <div className="flex min-w-0 items-center gap-3.5">
              <div className="flex h-13 w-13 shrink-0 items-center justify-center rounded-[12px] border border-[var(--color-action-primary)]/25 bg-[var(--color-brand-soft)] text-[18px] font-bold text-[var(--color-brand-soft-fg)]">
                {getInitials(activeWorkspace.name)}
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="truncate text-[20px] font-semibold leading-tight text-[var(--color-text-primary)]">
                    {activeWorkspace.name}
                  </h2>
                  <span
                    className={`cw-badge ${
                      activeWorkspace.role === "OWNER" ? "cw-badge-brand" : "cw-badge-neutral"
                    }`}
                  >
                    {activeWorkspace.role === "OWNER" ? (
                      <Crown size={11} />
                    ) : activeWorkspace.role === "ADMIN" ? (
                      <Shield size={11} />
                    ) : null}
                    <span>{getRoleLabel(activeWorkspace.role)}</span>
                  </span>
                </div>

                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-[var(--color-text-muted)]">
                  <span className="rounded-[5px] border border-[var(--color-border-subtle)] bg-[var(--color-neutral-50)] px-1.5 py-0.5 font-mono text-[11.5px] text-[var(--color-text-secondary)]">
                    /{activeWorkspace.slug}
                  </span>
                  {createdDateText && (
                    <span className="inline-flex items-center gap-1">
                      <Calendar size={12.5} />
                      <span>Tạo ngày {createdDateText}</span>
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
              <button
                type="button"
                onClick={() => onOpenWorkspaceModal("join")}
                className="cw-btn cw-btn-secondary cw-btn--sm"
              >
                <KeyRound size={14} />
                <span>Tham gia mã mời</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenWorkspaceModal("create")}
                className="cw-btn cw-btn-primary cw-btn--sm"
              >
                <Plus size={15} />
                <span>Tạo workspace</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 divide-y divide-[var(--color-border-subtle)] border-t border-[var(--color-border-subtle)] bg-[var(--color-neutral-50)] sm:grid-cols-4 sm:divide-x sm:divide-y-0">
            <div className="px-4 py-3.5 sm:px-5">
              <div className="flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--color-text-muted)]">
                <Users size={13} />
                <span>Thành viên</span>
              </div>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="text-[20px] font-semibold leading-none text-[var(--color-text-primary)]">
                  {members.length}
                </span>
                <span className="inline-flex items-center gap-1 text-[12px] text-[var(--color-text-secondary)]">
                  <span className="h-2 w-2 rounded-full bg-emerald-500" />
                  <span>{onlineCount} trực tuyến</span>
                </span>
              </div>
            </div>

            <div className="px-4 py-3.5 sm:px-5">
              <div className="flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--color-text-muted)]">
                <Hash size={13} />
                <span>Kênh thảo luận</span>
              </div>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="text-[20px] font-semibold leading-none text-[var(--color-text-primary)]">
                  {nonDmChannels.length}
                </span>
                <span className="text-[12px] text-[var(--color-text-secondary)]">
                  {totalUnread > 0 ? (
                    <span className="font-medium text-[var(--color-brand-soft-fg)]">
                      {totalUnread} tin chưa đọc
                    </span>
                  ) : (
                    `${joinedNonDmCount} đã tham gia`
                  )}
                </span>
              </div>
            </div>

            <div className="px-4 py-3.5 sm:px-5">
              <div className="flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--color-text-muted)]">
                <MessageSquare size={13} />
                <span>Tin nhắn trực tiếp</span>
              </div>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="text-[20px] font-semibold leading-none text-[var(--color-text-primary)]">
                  {dmChannels.length}
                </span>
                <span className="text-[12px] text-[var(--color-text-secondary)]">
                  cuộc hội thoại
                </span>
              </div>
            </div>

            <div className="px-4 py-3.5 sm:px-5">
              {canManageInvites ? (
                <>
                  <div className="flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--color-text-muted)]">
                    <KeyRound size={13} />
                    <span>Lời mời đang mở</span>
                  </div>
                  <div className="mt-1 flex items-baseline gap-2">
                    <span className="text-[20px] font-semibold leading-none text-[var(--color-text-primary)]">
                      {invites.length}
                    </span>
                    <span className="text-[12px] text-[var(--color-text-secondary)]">
                      {invites.length > 0 ? "mã còn hiệu lực" : "chưa tạo mã"}
                    </span>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--color-text-muted)]">
                    <Building2 size={13} />
                    <span>Workspace của bạn</span>
                  </div>
                  <div className="mt-1 flex items-baseline gap-2">
                    <span className="text-[20px] font-semibold leading-none text-[var(--color-text-primary)]">
                      {workspaces.length}
                    </span>
                    <span className="text-[12px] text-[var(--color-text-secondary)]">
                      không gian tham gia
                    </span>
                  </div>
                </>
              )}
            </div>
          </div>
        </section>

        {/* Main 2-Column Content */}
        <div className="grid items-start gap-5 lg:grid-cols-12">
          {/* Left Column: Channels & Members */}
          <div className="space-y-5 lg:col-span-7">
            {/* Quick Channels Overview */}
            <section className="cw-card p-5">
              <div className="flex items-center justify-between gap-3 border-b border-[var(--color-border-subtle)] pb-3">
                <div className="flex items-center gap-2">
                  <Hash size={16} className="text-[var(--color-text-muted)]" />
                  <h3 className="text-[15px] font-semibold text-[var(--color-text-primary)]">
                    Kênh trong Workspace
                  </h3>
                  <span className="cw-badge cw-badge-neutral !px-2 !py-0 !text-[11px]">
                    {nonDmChannels.length}
                  </span>
                </div>
                <span className="hidden text-[12px] text-[var(--color-text-muted)] sm:inline">
                  Chọn kênh để vào trò chuyện nhanh
                </span>
              </div>

              {nonDmChannels.length === 0 ? (
                <div className="mt-3 rounded-[10px] border border-dashed border-[var(--color-border-default)] bg-[var(--color-neutral-50)] px-4 py-6 text-center">
                  <Hash
                    size={20}
                    className="mx-auto mb-1.5 text-[var(--color-text-muted)] opacity-75"
                  />
                  <div className="text-[13.5px] font-medium text-[var(--color-text-primary)]">
                    Chưa có kênh thảo luận nào
                  </div>
                  <p className="mt-1 text-[12px] text-[var(--color-text-muted)]">
                    Nhấn nút <span className="font-semibold text-[var(--color-text-secondary)]">+</span> ở đầu
                    thanh kênh bên trái để tạo kênh đầu tiên cho đội nhóm.
                  </p>
                </div>
              ) : (
                <>
                  <ul className="mt-2 divide-y divide-[var(--color-border-subtle)]">
                    {visibleChannels.map((ch) => (
                      <li
                        key={ch.id}
                        className="flex items-center justify-between gap-3 py-2.5 first:pt-2 last:pb-0"
                      >
                        <button
                          type="button"
                          onClick={() => (ch.joined ? onSelectChannel(ch.id) : onJoinChannel(ch.id))}
                          className="group flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-[8px] px-1.5 py-1 text-left transition hover:bg-[var(--color-neutral-50)]"
                        >
                          <span
                            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] ${
                              ch.joined
                                ? "bg-[var(--color-brand-soft)] text-[var(--color-brand-soft-fg)]"
                                : "bg-[var(--color-neutral-100)] text-[var(--color-text-muted)]"
                            }`}
                          >
                            {ch.kind === "PRIVATE" ? <Lock size={14} /> : <Hash size={14} />}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="truncate text-[13.5px] font-semibold text-[var(--color-text-primary)] group-hover:text-[var(--color-action-primary)]">
                                {ch.name}
                              </span>
                              {ch.category && (
                                <span className="cw-badge cw-badge-neutral !px-1.5 !py-0 !text-[10.5px]">
                                  {ch.category}
                                </span>
                              )}
                              {ch.slowmodeSeconds > 0 && (
                                <span className="inline-flex items-center gap-0.5 text-[11px] text-[var(--color-text-muted)]">
                                  <Timer size={11} />
                                  <span>{ch.slowmodeSeconds}s</span>
                                </span>
                              )}
                              {ch.archivedAt && (
                                <span className="cw-badge cw-badge-warn !px-1.5 !py-0 !text-[10.5px]">
                                  Lưu trữ
                                </span>
                              )}
                            </div>
                            <div className="truncate text-[12px] text-[var(--color-text-muted)]">
                              {ch.topic
                                ? ch.topic
                                : ch.kind === "PRIVATE"
                                  ? "Kênh riêng tư"
                                  : "Kênh công khai"}
                            </div>
                          </div>
                        </button>

                        <div className="flex shrink-0 items-center gap-2">
                          {ch.joined ? (
                            <>
                              {ch.unreadCount > 0 && (
                                <span className="cw-badge cw-badge-brand !px-2 !text-[11px]">
                                  {ch.unreadCount} mới
                                </span>
                              )}
                              <button
                                type="button"
                                onClick={() => onSelectChannel(ch.id)}
                                className="cw-btn cw-btn-ghost !h-8 !px-2.5 !text-[12.5px]"
                              >
                                <span>Mở</span>
                                <ArrowRight size={13} />
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              disabled={isJoiningChannel}
                              onClick={() => onJoinChannel(ch.id)}
                              className="cw-btn cw-btn-submit !h-7 !px-2.5 !text-[12px]"
                            >
                              Tham gia
                            </button>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>

                  {nonDmChannels.length > 6 && (
                    <button
                      type="button"
                      onClick={() => setShowAllChannels((v) => !v)}
                      className="mt-3 w-full cursor-pointer rounded-[8px] border border-[var(--color-border-subtle)] bg-[var(--color-neutral-50)] py-1.5 text-[12.5px] font-medium text-[var(--color-text-secondary)] transition hover:border-[var(--color-border-focus)] hover:text-[var(--color-text-primary)]"
                    >
                      {showAllChannels
                        ? "Thu gọn danh sách kênh"
                        : `Xem tất cả ${nonDmChannels.length} kênh`}
                    </button>
                  )}
                </>
              )}
            </section>

            {/* Members Section */}
            <section className="cw-card p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--color-border-subtle)] pb-3">
                <div className="flex items-center gap-2">
                  <Users size={16} className="text-[var(--color-text-muted)]" />
                  <h3 className="text-[15px] font-semibold text-[var(--color-text-primary)]">
                    Thành viên
                  </h3>
                  <span className="cw-badge cw-badge-neutral !px-2 !py-0 !text-[11px]">
                    {members.length}
                  </span>
                </div>
                <span className="inline-flex items-center gap-1.5 text-[12px] text-[var(--color-text-muted)]">
                  <span className="h-2 w-2 rounded-full bg-emerald-500" />
                  <span>{onlineCount} đang trực tuyến</span>
                </span>
              </div>

              {members.length > 1 && (
                <div className="relative mt-3">
                  <Search
                    size={14}
                    className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-[var(--color-text-muted)]"
                  />
                  <input
                    type="text"
                    value={memberSearch}
                    onChange={(e) => setMemberSearch(e.target.value)}
                    placeholder="Tìm thành viên theo tên, email hoặc vai trò..."
                    className="cw-field cw-field--sm !pl-8"
                  />
                </div>
              )}

              <ul className="mt-2 divide-y divide-[var(--color-border-subtle)]">
                {filteredMembers.map((member) => {
                  const mp = presences.get(member.userId);
                  const status = mp?.status ?? "OFFLINE";
                  const isMe = member.userId === currentUserId;
                  const joinedDate = formatShortDate(member.joinedAt);

                  return (
                    <li
                      key={member.userId}
                      className="flex items-center justify-between gap-3 py-3 text-[13px] last:pb-0"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--color-avatar-bg)] text-[12.5px] font-bold text-[var(--color-avatar-fg)]">
                          {getInitials(member.displayName)}
                          <span
                            title={getPresenceLabel(status)}
                            className={`absolute right-0 bottom-0 h-2.5 w-2.5 rounded-full ring-2 ring-[var(--color-bg-surface)] ${getPresenceDotClass(
                              status,
                            )}`}
                          />
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate font-semibold text-[var(--color-text-primary)]">
                              {member.displayName}
                            </span>
                            {isMe && (
                              <span className="rounded-[4px] bg-[var(--color-neutral-100)] px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--color-text-muted)]">
                                Bạn
                              </span>
                            )}
                            {mp?.customEmoji && <span className="shrink-0">{mp.customEmoji}</span>}
                          </div>
                          <div className="flex flex-wrap items-center gap-x-2 text-[12px] text-[var(--color-text-muted)]">
                            <span className="truncate">
                              {mp?.customText ? mp.customText : member.email}
                            </span>
                            {joinedDate && (
                              <span className="hidden text-[11.5px] opacity-80 sm:inline">
                                · Tham gia {joinedDate}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        {!isMe && (
                          <button
                            type="button"
                            disabled={isOpeningDm}
                            onClick={() => onStartDm(member.userId)}
                            title={`Nhắn tin với ${member.displayName}`}
                            aria-label={`Nhắn tin với ${member.displayName}`}
                            className="cw-btn cw-btn-ghost cw-btn--icon !h-8 !w-8"
                          >
                            <MessageSquare size={15} />
                          </button>
                        )}

                        {activeWorkspace.role === "OWNER" && member.role !== "OWNER" ? (
                          <Select
                            value={member.role}
                            className="w-28"
                            options={[
                              { value: "MEMBER", label: "MEMBER" },
                              { value: "ADMIN", label: "ADMIN" },
                            ]}
                            onChange={(role) =>
                              onUpdateMemberRole(member.userId, role as "ADMIN" | "MEMBER")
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
                      </div>
                    </li>
                  );
                })}

                {filteredMembers.length === 0 && (
                  <li className="py-5 text-center text-[12.5px] text-[var(--color-text-muted)]">
                    Không tìm thấy thành viên nào khớp với &ldquo;{memberSearch}&rdquo;
                  </li>
                )}
              </ul>

              {members.length === 1 && canManageInvites && (
                <div className="mt-4 flex items-center gap-2.5 rounded-[9px] border border-[var(--color-border-subtle)] bg-[var(--color-neutral-50)] px-3.5 py-2.5 text-[12px] text-[var(--color-text-secondary)]">
                  <UserPlus size={15} className="shrink-0 text-[var(--color-action-primary)]" />
                  <span>
                    Workspace mới chỉ có mình bạn. Tạo mã mời ở khung bên cạnh để mời đồng đội tham
                    gia cùng.
                  </span>
                </div>
              )}
            </section>
          </div>

          {/* Right Column: Invites / Permissions, Workspace Switcher, Danger Zone */}
          <div className="space-y-5 lg:col-span-5">
            {canManageInvites ? (
              <section className="cw-card p-5">
                <div className="border-b border-[var(--color-border-subtle)] pb-3">
                  <div className="flex items-center gap-2">
                    <KeyRound size={16} className="text-[var(--color-text-muted)]" />
                    <h3 className="text-[15px] font-semibold text-[var(--color-text-primary)]">
                      Lời mời tham gia
                    </h3>
                  </div>
                  <p className="mt-0.5 text-[12px] text-[var(--color-text-muted)]">
                    Tạo mã hoặc đường link mời có giới hạn số lượt và thời hạn hiệu lực.
                  </p>
                </div>

                <form
                  onSubmit={handleSubmitInvite}
                  noValidate
                  className="mt-4 space-y-3 rounded-[10px] border border-[var(--color-border-subtle)] bg-[var(--color-neutral-50)] p-3.5"
                >
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="mb-1 block text-[12px] font-medium text-[var(--color-text-secondary)]">
                        Vai trò khi vào
                      </label>
                      <Select
                        value={inviteRole}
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
                        onChange={(e) => {
                          setInviteMaxUses(e.target.value);
                          if (inviteValidationError) setInviteValidationError(null);
                        }}
                        className={
                          inviteValidationError
                            ? "cw-field cw-field--sm cw-field--error"
                            : "cw-field cw-field--sm"
                        }
                      />
                    </div>
                  </div>

                  <div className="flex items-end gap-2.5">
                    <div className="flex-1">
                      <label className="mb-1 block text-[12px] font-medium text-[var(--color-text-secondary)]">
                        Thời hạn hiệu lực
                      </label>
                      <Select
                        value={inviteExpiryHours}
                        options={EXPIRY_OPTIONS}
                        onChange={setInviteExpiryHours}
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={isCreatingInvite}
                      className="cw-btn cw-btn-submit cw-btn--sm shrink-0"
                    >
                      <Plus size={14} />
                      <span>{isCreatingInvite ? "Đang tạo..." : "Tạo mã mời"}</span>
                    </button>
                  </div>

                  {inviteValidationError && (
                    <p className="text-[12px] text-[var(--color-danger)]">
                      {inviteValidationError}
                    </p>
                  )}
                </form>

                {createdInvite && (() => {
                  const inviteLink = `${window.location.origin}/invite/${createdInvite.token}`;
                  return (
                    <div className="mt-4 rounded-[10px] border border-[var(--color-success-soft-border)] bg-[var(--color-success-soft-bg)] p-3.5 text-[12px]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[var(--color-success-soft-fg)]">
                          Mã mời mới (chỉ hiển thị 1 lần)
                        </span>
                        <button
                          type="button"
                          onClick={onDismissCreatedInvite}
                          aria-label="Ẩn mã mời"
                          className="cw-btn cw-btn-ghost !h-6 !w-6 !p-0"
                        >
                          <X size={13} />
                        </button>
                      </div>

                      <code className="mt-2 block break-all rounded-[6px] border border-[var(--color-border-default)] bg-[var(--color-bg-surface)] px-2.5 py-2 text-[12px] text-[var(--color-text-primary)]">
                        {createdInvite.token}
                      </code>

                      <div className="mt-2.5 grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => handleCopyText("token", createdInvite.token)}
                          className="cw-btn cw-btn-secondary !h-8 !px-2.5 !text-[12px]"
                        >
                          {copiedField === "token" ? <Check size={13} /> : <Copy size={13} />}
                          <span>{copiedField === "token" ? "Đã chép mã" : "Sao chép mã"}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCopyText("link", inviteLink)}
                          className="cw-btn cw-btn-secondary !h-8 !px-2.5 !text-[12px]"
                        >
                          {copiedField === "link" ? <Check size={13} /> : <Link2 size={13} />}
                          <span>{copiedField === "link" ? "Đã chép link" : "Sao chép link"}</span>
                        </button>
                      </div>
                    </div>
                  );
                })()}

                <div className="mt-4">
                  <div className="mb-1.5 flex items-center justify-between text-[11.5px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
                    <span>Lời mời đang hoạt động</span>
                    <span>{invites.length}</span>
                  </div>

                  {invites.length === 0 ? (
                    <div className="rounded-[9px] border border-dashed border-[var(--color-border-default)] px-3.5 py-4 text-center text-[12.5px] text-[var(--color-text-muted)]">
                      Chưa có lời mời nào đang hoạt động.
                    </div>
                  ) : (
                    <ul className="divide-y divide-[var(--color-border-subtle)] text-[13px]">
                      {invites.map((inv) => {
                        const expiry = formatExpiryStatus(inv.expiresAt);
                        const usagePercent = Math.min(
                          100,
                          Math.round((inv.usedCount / Math.max(1, inv.maxUses)) * 100),
                        );

                        return (
                          <li
                            key={inv.id}
                            className="flex items-center justify-between gap-3 py-3 last:pb-0"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="cw-badge cw-badge-neutral !px-2 !py-0 !text-[11px]">
                                  {inv.role}
                                </span>
                                <span className="font-mono text-[12px] font-medium text-[var(--color-text-secondary)]">
                                  {inv.usedCount}/{inv.maxUses} lượt
                                </span>
                                {expiry.label && (
                                  <span
                                    className={`inline-flex items-center gap-1 text-[11.5px] ${
                                      expiry.expired
                                        ? "font-medium text-[var(--color-danger)]"
                                        : "text-[var(--color-text-muted)]"
                                    }`}
                                  >
                                    <Clock size={11} />
                                    <span>{expiry.label}</span>
                                  </span>
                                )}
                              </div>
                              <div className="mt-1.5 h-1.5 w-full max-w-[180px] overflow-hidden rounded-full bg-[var(--color-neutral-100)]">
                                <div
                                  className="h-full rounded-full bg-[var(--color-action-primary)] transition-all"
                                  style={{ width: `${usagePercent}%` }}
                                />
                              </div>
                            </div>

                            <button
                              type="button"
                              disabled={isRevokingInvite}
                              onClick={() => onRevokeInvite(inv.id)}
                              className="cw-btn cw-btn-danger-soft !h-7 shrink-0 !px-2.5 !text-[12px]"
                            >
                              <Trash2 size={13} />
                              <span>Thu hồi</span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </section>
            ) : (
              <section className="cw-card p-5">
                <div className="flex items-center gap-2 border-b border-[var(--color-border-subtle)] pb-3">
                  <Shield size={16} className="text-[var(--color-text-muted)]" />
                  <h3 className="text-[15px] font-semibold text-[var(--color-text-primary)]">
                    Quyền hạn của bạn
                  </h3>
                </div>
                <p className="mt-3 text-[13px] leading-relaxed text-[var(--color-text-secondary)]">
                  Bạn đang tham gia với vai trò{" "}
                  <strong className="font-semibold text-[var(--color-text-primary)]">
                    Thành viên
                  </strong>
                  . Bạn có thể tạo hoặc tham gia kênh công khai, nhắn tin trực tiếp và tuỳ chỉnh
                  trạng thái hiện diện.
                </p>
                <p className="mt-2 text-[12px] text-[var(--color-text-muted)]">
                  Liên hệ quản trị viên hoặc chủ sở hữu workspace nếu cần mời thêm người mới.
                </p>
              </section>
            )}

            {/* Quick Workspace Switcher Card when user belongs to multiple workspaces */}
            {workspaces.length > 1 && (
              <section className="cw-card p-5">
                <div className="flex items-center justify-between border-b border-[var(--color-border-subtle)] pb-3">
                  <div className="flex items-center gap-2">
                    <Building2 size={16} className="text-[var(--color-text-muted)]" />
                    <h3 className="text-[15px] font-semibold text-[var(--color-text-primary)]">
                      Workspace của bạn
                    </h3>
                  </div>
                  <span className="cw-badge cw-badge-neutral !px-2 !py-0 !text-[11px]">
                    {workspaces.length}
                  </span>
                </div>

                <ul className="mt-2 space-y-1">
                  {workspaces.map((ws) => {
                    const isCurrent = ws.id === activeWorkspace.id;
                    return (
                      <li key={ws.id}>
                        <button
                          type="button"
                          onClick={() => onSelectWorkspace(ws.id)}
                          className={`flex w-full cursor-pointer items-center justify-between gap-2.5 rounded-[8px] px-2.5 py-2 text-left transition ${
                            isCurrent
                              ? "bg-[var(--color-brand-soft)] text-[var(--color-brand-soft-fg)]"
                              : "hover:bg-[var(--color-neutral-100)]"
                          }`}
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <span
                              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-[7px] text-[11px] font-bold ${
                                isCurrent
                                  ? "bg-[var(--color-action-primary)] text-[var(--color-text-on-action)]"
                                  : "bg-[var(--color-neutral-100)] text-[var(--color-text-secondary)]"
                              }`}
                            >
                              {getInitials(ws.name)}
                            </span>
                            <div className="min-w-0">
                              <div className="truncate text-[13px] font-semibold">{ws.name}</div>
                              <div className="truncate font-mono text-[11px] opacity-75">
                                /{ws.slug}
                              </div>
                            </div>
                          </div>
                          <span className="cw-badge cw-badge-neutral shrink-0 !px-1.5 !py-0 !text-[10.5px]">
                            {ws.role}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}

            {/* Danger Zone for OWNER */}
            {activeWorkspace.role === "OWNER" && (
              <section className="cw-card border-[var(--color-danger-soft-border)] p-5">
                <div className="flex items-start gap-3">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] bg-[var(--color-danger-soft-bg)] text-[var(--color-danger-soft-fg)]">
                    <AlertTriangle size={16} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <h3 className="text-[14.5px] font-semibold text-[var(--color-text-primary)]">
                      Vùng nguy hiểm
                    </h3>
                    <p className="mt-1 text-[12.5px] leading-relaxed text-[var(--color-text-muted)]">
                      Xóa workspace{" "}
                      <strong className="font-semibold text-[var(--color-text-primary)]">
                        {activeWorkspace.name}
                      </strong>{" "}
                      sẽ đóng quyền truy cập của tất cả thành viên vào workspace và các kênh bên
                      trong.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setDeleteConfirmSlug("");
                        setShowDeleteModal(true);
                      }}
                      className="cw-btn cw-btn-danger-soft cw-btn--sm mt-3"
                    >
                      <Trash2 size={14} />
                      <span>Xóa workspace...</span>
                    </button>
                  </div>
                </div>
              </section>
            )}
          </div>
        </div>
      </div>

      {/* Confirm Delete Workspace Modal */}
      {showDeleteModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 px-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) {
              setShowDeleteModal(false);
              setDeleteConfirmSlug("");
            }
          }}
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby={deleteModalTitleId}
            onSubmit={handleConfirmDelete}
            className="cw-card w-full max-w-md space-y-4 p-5 shadow-xl"
          >
            <div className="flex items-start justify-between gap-3 border-b border-[var(--color-border-subtle)] pb-3">
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] bg-[var(--color-danger-soft-bg)] text-[var(--color-danger-soft-fg)]">
                  <AlertTriangle size={16} />
                </span>
                <h2
                  id={deleteModalTitleId}
                  className="text-[15px] font-semibold text-[var(--color-text-primary)]"
                >
                  Xác nhận xóa workspace
                </h2>
              </div>
              <button
                type="button"
                aria-label="Đóng"
                onClick={() => {
                  setShowDeleteModal(false);
                  setDeleteConfirmSlug("");
                }}
                className="cw-btn cw-btn-ghost !h-7 !w-7 !p-0"
              >
                <X size={15} />
              </button>
            </div>

            <p className="text-[13px] leading-relaxed text-[var(--color-text-secondary)]">
              Để xác nhận xóa{" "}
              <strong className="font-semibold text-[var(--color-text-primary)]">
                {activeWorkspace.name}
              </strong>
              , hãy nhập chính xác slug{" "}
              <code className="rounded-[5px] border border-[var(--color-border-default)] bg-[var(--color-neutral-50)] px-1.5 py-0.5 font-mono text-[12px] text-[var(--color-text-primary)]">
                {activeWorkspace.slug}
              </code>{" "}
              vào ô bên dưới.
            </p>

            <input
              type="text"
              autoFocus
              value={deleteConfirmSlug}
              onChange={(e) => setDeleteConfirmSlug(e.target.value)}
              placeholder={activeWorkspace.slug}
              className="cw-field cw-field--sm font-mono"
            />

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setShowDeleteModal(false);
                  setDeleteConfirmSlug("");
                }}
                className="cw-btn cw-btn-secondary cw-btn--sm"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={
                  isDeletingWorkspace || deleteConfirmSlug.trim() !== activeWorkspace.slug
                }
                className="cw-btn cw-btn-danger-soft cw-btn--sm"
              >
                <Trash2 size={14} />
                <span>{isDeletingWorkspace ? "Đang xóa..." : "Xác nhận xóa"}</span>
              </button>
            </div>
          </form>
        </div>
      )}
    </main>
  );
}
