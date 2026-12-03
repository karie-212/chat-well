import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Archive,
  ArrowUp,
  AtSign,
  Check,
  Copy,
  Hash,
  Loader2,
  Lock,
  Pencil,
  RefreshCw,
  SendHorizontal,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { ApiError } from "../../shared/api/httpClient";
import type { ChannelSummary } from "../channel/channelApi";
import {
  deleteMessage,
  editMessage,
  fetchMessages,
  sendMessage,
  type ChatMessage,
  type MessagePage,
} from "./messageApi";

interface ChatPaneProps {
  channel: ChannelSummary;
  currentUserId: string;
  canModerate: boolean;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }
  return name.slice(0, 2).toUpperCase();
}

function formatTime(iso: string): string {
  const date = new Date(iso);
  return date.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
}

function formatDateLabel(iso: string): string {
  const date = new Date(iso);
  const now = new Date();
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);

  if (date.toDateString() === now.toDateString()) return "Hôm nay";
  if (date.toDateString() === yesterday.toDateString()) return "Hôm qua";
  return date.toLocaleDateString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function isSameDay(a: string, b: string): boolean {
  return new Date(a).toDateString() === new Date(b).toDateString();
}

function shouldGroupWithPrevious(prev: ChatMessage | undefined, curr: ChatMessage): boolean {
  if (!prev) return false;
  if (prev.senderId !== curr.senderId) return false;
  if (!isSameDay(prev.createdAt, curr.createdAt)) return false;
  const diffMs = new Date(curr.createdAt).getTime() - new Date(prev.createdAt).getTime();
  return diffMs >= 0 && diffMs < 5 * 60 * 1000;
}

function mergeBySeq(existing: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] {
  const map = new Map<number, ChatMessage>();
  for (const m of existing) map.set(m.seq, m);
  for (const m of incoming) map.set(m.seq, m);
  return Array.from(map.values()).sort((a, b) => a.seq - b.seq);
}

export function ChatPane({ channel, currentUserId, canModerate }: ChatPaneProps) {
  const queryClient = useQueryClient();
  const queryKey = ["messages", channel.id] as const;

  const [loadingOlder, setLoadingOlder] = useState(false);
  const [draft, setDraft] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const bottomRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const pendingClientIdRef = useRef<string | null>(null);

  const messagesQuery = useQuery({
    queryKey,
    queryFn: () => fetchMessages(channel.id, { limit: 40 }),
  });

  const messages = messagesQuery.data?.items ?? [];
  const hasMore = messagesQuery.data?.hasMore ?? false;
  const lastSeq = messages.length > 0 ? messages[messages.length - 1].seq : 0;

  useEffect(() => {
    if (lastSeq > 0) {
      bottomRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [lastSeq]);

  function upsertInCache(incoming: ChatMessage[], nextHasMore?: boolean) {
    queryClient.setQueryData<MessagePage>(queryKey, (prev) => {
      const merged = mergeBySeq(prev?.items ?? [], incoming);
      return {
        items: merged,
        hasMore: nextHasMore ?? prev?.hasMore ?? false,
        nextBeforeSeq: merged.length > 0 ? merged[0].seq : null,
        nextAfterSeq: merged.length > 0 ? merged[merged.length - 1].seq : null,
      };
    });
  }

  const sendMutation = useMutation({
    mutationFn: ({ clientMsgId, body }: { clientMsgId: string; body: string }) =>
      sendMessage(channel.id, { clientMsgId, body }),
    onSuccess: (sent) => {
      upsertInCache([sent]);
      setDraft("");
      setError(null);
      pendingClientIdRef.current = null;
      if (textareaRef.current) {
        textareaRef.current.style.height = "auto";
      }
    },
    onError: (err) => {
      setError(err instanceof ApiError ? err.message : "Gửi tin nhắn thất bại");
    },
  });

  const editMutation = useMutation({
    mutationFn: ({ id, body }: { id: string; body: string }) => editMessage(id, body),
    onSuccess: (updated) => {
      upsertInCache([updated]);
      setEditingId(null);
      setEditDraft("");
      setError(null);
    },
    onError: (err) => {
      setError(err instanceof ApiError ? err.message : "Sửa tin nhắn thất bại");
    },
  });

  const deleteMutation = useMutation({
    mutationFn: deleteMessage,
    onSuccess: (deleted) => {
      upsertInCache([deleted]);
      if (editingId === deleted.id) {
        setEditingId(null);
      }
      setError(null);
    },
    onError: (err) => {
      setError(err instanceof ApiError ? err.message : "Xóa tin nhắn thất bại");
    },
  });

  async function handleLoadOlder() {
    if (loadingOlder || messages.length === 0) return;
    const oldestSeq = messages[0].seq;
    const prevScrollHeight = listRef.current?.scrollHeight ?? 0;

    setLoadingOlder(true);
    try {
      const page = await fetchMessages(channel.id, { beforeSeq: oldestSeq, limit: 40 });
      upsertInCache(page.items, page.hasMore);
      requestAnimationFrame(() => {
        if (listRef.current) {
          const delta = listRef.current.scrollHeight - prevScrollHeight;
          listRef.current.scrollTop += delta;
        }
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Không thể tải tin nhắn cũ");
    } finally {
      setLoadingOlder(false);
    }
  }

  async function handleSyncLatest() {
    if (messages.length === 0) {
      messagesQuery.refetch();
      return;
    }
    try {
      const page = await fetchMessages(channel.id, { afterSeq: lastSeq, limit: 50 });
      if (page.items.length > 0) {
        upsertInCache(page.items);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Không thể làm mới tin nhắn");
    }
  }

  function handleSend() {
    const trimmed = draft.trim();
    if (!trimmed || sendMutation.isPending || channel.archivedAt) return;
    if (!pendingClientIdRef.current) {
      pendingClientIdRef.current = crypto.randomUUID();
    }
    sendMutation.mutate({ clientMsgId: pendingClientIdRef.current, body: trimmed });
  }

  function handleComposerKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  }

  function handleCopy(msg: ChatMessage) {
    navigator.clipboard?.writeText(msg.body);
    setCopiedId(msg.id);
    setTimeout(() => setCopiedId((prev) => (prev === msg.id ? null : prev)), 1500);
  }

  const channelLabel =
    channel.kind === "DM" ? channel.dmPeer?.displayName ?? "DM" : channel.name ?? "";

  return (
    <div className="flex h-full min-h-0 flex-col bg-[var(--color-bg-page)]">
      {error && (
        <div className="mx-5 mt-3 flex items-center justify-between gap-3 rounded-[8px] border border-[var(--color-danger-soft-border)] bg-[var(--color-danger-soft-bg)] px-3.5 py-2 text-[13px] text-[var(--color-danger-soft-fg)]">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="rounded p-0.5 hover:bg-black/5"
          >
            <X size={14} />
          </button>
        </div>
      )}

      <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6">
        <div className="mx-auto flex max-w-4xl flex-col">
          {hasMore ? (
            <div className="mb-5 flex justify-center">
              <button
                type="button"
                onClick={handleLoadOlder}
                disabled={loadingOlder}
                className="cw-btn cw-btn-secondary cw-btn--sm"
              >
                {loadingOlder ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <ArrowUp size={14} />
                )}
                <span>{loadingOlder ? "Đang tải..." : "Tải tin nhắn cũ hơn"}</span>
              </button>
            </div>
          ) : (
            <div className="mb-6 border-b border-[var(--color-border-default)] pb-5">
              <div className="flex h-12 w-12 items-center justify-center rounded-[12px] border border-[var(--color-border-default)] bg-[var(--color-bg-surface)] text-[var(--color-text-secondary)]">
                {channel.kind === "DM" ? (
                  <AtSign size={22} />
                ) : channel.kind === "PRIVATE" ? (
                  <Lock size={22} />
                ) : (
                  <Hash size={22} />
                )}
              </div>
              <h2 className="mt-3 text-[20px] font-bold tracking-tight text-[var(--color-text-primary)]">
                {channel.kind === "DM" ? channelLabel : `# ${channelLabel}`}
              </h2>
              <p className="mt-1 text-[13px] text-[var(--color-text-muted)]">
                {channel.kind === "DM"
                  ? `Đây là khởi đầu cuộc trò chuyện trực tiếp giữa bạn và ${channelLabel}.`
                  : `Đây là khởi đầu của kênh ${channelLabel}. Mọi tin nhắn được sắp xếp chính xác theo số thứ tự seq.`}
              </p>
            </div>
          )}

          {messagesQuery.isLoading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-[13px] text-[var(--color-text-muted)]">
              <Loader2 size={16} className="animate-spin" />
              <span>Đang tải lịch sử tin nhắn...</span>
            </div>
          ) : messages.length === 0 ? (
            <div className="cw-card flex flex-col items-center justify-center px-6 py-10 text-center">
              <p className="text-[14px] font-medium text-[var(--color-text-secondary)]">
                Chưa có tin nhắn nào trong kênh này
              </p>
              <p className="mt-1 text-[13px] text-[var(--color-text-muted)]">
                Hãy gửi tin nhắn đầu tiên để bắt đầu cuộc trò chuyện.
              </p>
            </div>
          ) : (
            <div className="space-y-0.5">
              {messages.map((msg, idx) => {
                const prev = idx > 0 ? messages[idx - 1] : undefined;
                const showDateDivider = !prev || !isSameDay(prev.createdAt, msg.createdAt);
                const grouped = !showDateDivider && shouldGroupWithPrevious(prev, msg);
                const isOwn = msg.senderId === currentUserId;
                const isDeleted = Boolean(msg.deletedAt);
                const isEditing = editingId === msg.id;

                return (
                  <div key={msg.id}>
                    {showDateDivider && (
                      <div className="my-4 flex items-center gap-3">
                        <div className="h-px flex-1 bg-[var(--color-border-default)]" />
                        <span className="rounded-full border border-[var(--color-border-default)] bg-[var(--color-bg-surface)] px-3 py-0.5 text-[11px] font-semibold text-[var(--color-text-muted)]">
                          {formatDateLabel(msg.createdAt)}
                        </span>
                        <div className="h-px flex-1 bg-[var(--color-border-default)]" />
                      </div>
                    )}

                    <article
                      className={`group relative flex gap-3 rounded-[8px] px-2.5 transition hover:bg-[var(--color-neutral-100)] ${
                        grouped ? "py-1" : "mt-2.5 pt-2 pb-1.5"
                      }`}
                    >
                      {grouped ? (
                        <div className="flex w-9 shrink-0 items-start justify-end pt-0.5">
                          <span className="font-mono text-[10px] text-[var(--color-text-muted)] opacity-0 transition group-hover:opacity-100">
                            {formatTime(msg.createdAt)}
                          </span>
                        </div>
                      ) : (
                        <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] border border-[var(--color-border-default)] bg-[var(--color-avatar-bg)] text-[12px] font-bold text-[var(--color-avatar-fg)]">
                          {getInitials(msg.senderDisplayName)}
                        </div>
                      )}

                      <div className="min-w-0 flex-1">
                        {!grouped && (
                          <div className="mb-0.5 flex flex-wrap items-baseline gap-2">
                            <span className="text-[14px] font-semibold text-[var(--color-text-primary)]">
                              {msg.senderDisplayName}
                            </span>
                            <span className="text-[11px] text-[var(--color-text-muted)]">
                              {formatTime(msg.createdAt)}
                            </span>
                            <span className="font-mono text-[10px] text-[var(--color-text-muted)] opacity-60">
                              #{msg.seq}
                            </span>
                          </div>
                        )}

                        {isEditing ? (
                          <div className="mt-1 space-y-2">
                            <textarea
                              value={editDraft}
                              onChange={(e) => setEditDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Escape") {
                                  setEditingId(null);
                                } else if (e.key === "Enter" && !e.shiftKey) {
                                  e.preventDefault();
                                  if (editDraft.trim()) {
                                    editMutation.mutate({ id: msg.id, body: editDraft.trim() });
                                  }
                                }
                              }}
                              rows={2}
                              maxLength={4000}
                              className="cw-field !h-auto py-2 leading-relaxed"
                              autoFocus
                            />
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={!editDraft.trim() || editMutation.isPending}
                                onClick={() =>
                                  editMutation.mutate({ id: msg.id, body: editDraft.trim() })
                                }
                                className="cw-btn cw-btn-primary cw-btn--sm !h-7 !px-3 !text-[12px]"
                              >
                                Lưu thay đổi
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingId(null)}
                                className="cw-btn cw-btn-secondary cw-btn--sm !h-7 !px-3 !text-[12px]"
                              >
                                Hủy
                              </button>
                              <span className="text-[11px] text-[var(--color-text-muted)]">
                                Esc để hủy · Enter để lưu
                              </span>
                            </div>
                          </div>
                        ) : isDeleted ? (
                          <p className="flex items-center gap-1.5 text-[13px] italic text-[var(--color-text-muted)]">
                            <Trash2 size={13} className="opacity-70" />
                            <span>Tin nhắn đã bị xóa</span>
                          </p>
                        ) : (
                          <p className="whitespace-pre-wrap break-words text-[14px] leading-[1.55] text-[var(--color-text-primary)]">
                            {msg.body}
                            {msg.editedAt && (
                              <span className="ml-1.5 text-[11px] text-[var(--color-text-muted)]">
                                (đã sửa)
                              </span>
                            )}
                          </p>
                        )}
                      </div>

                      {!isDeleted && !isEditing && (
                        <div className="absolute -top-3 right-2 hidden items-center gap-0.5 rounded-[8px] border border-[var(--color-border-default)] bg-[var(--color-bg-surface)] p-0.5 group-hover:flex">
                          <button
                            type="button"
                            title="Sao chép"
                            onClick={() => handleCopy(msg)}
                            className="cw-btn cw-btn-ghost !h-7 !w-7 !p-0"
                          >
                            {copiedId === msg.id ? <Check size={13} /> : <Copy size={13} />}
                          </button>

                          {isOwn && !channel.archivedAt && (
                            <button
                              type="button"
                              title="Chỉnh sửa"
                              onClick={() => {
                                setEditingId(msg.id);
                                setEditDraft(msg.body);
                              }}
                              className="cw-btn cw-btn-ghost !h-7 !w-7 !p-0"
                            >
                              <Pencil size={13} />
                            </button>
                          )}

                          {(isOwn || canModerate) && (
                            <button
                              type="button"
                              title="Xóa tin nhắn"
                              onClick={() => deleteMutation.mutate(msg.id)}
                              className="cw-btn cw-btn-ghost !h-7 !w-7 !p-0 hover:!text-[var(--color-danger)]"
                            >
                              <Trash2 size={13} />
                            </button>
                          )}
                        </div>
                      )}
                    </article>
                  </div>
                );
              })}
            </div>
          )}

          <div ref={bottomRef} />
        </div>
      </div>

      <div className="shrink-0 border-t border-[var(--color-border-default)] bg-[var(--color-bg-surface)] px-4 py-3 sm:px-6">
        <div className="mx-auto max-w-4xl">
          {channel.archivedAt ? (
            <div className="flex items-center justify-center gap-2 rounded-[8px] border border-[var(--color-border-default)] bg-[var(--color-neutral-50)] px-4 py-3 text-[13px] text-[var(--color-text-muted)]">
              <Archive size={15} />
              <span>Kênh này đã được lưu trữ — bạn chỉ có thể xem lại lịch sử tin nhắn.</span>
            </div>
          ) : (
            <div className="rounded-[10px] border border-[var(--color-border-input)] bg-[var(--color-bg-surface)] transition-colors focus-within:border-[var(--color-border-focus)] hover:border-[var(--color-border-focus)]">
              <textarea
                ref={textareaRef}
                rows={1}
                maxLength={4000}
                value={draft}
                onChange={(e) => {
                  setDraft(e.target.value);
                  pendingClientIdRef.current = null;
                  e.target.style.height = "auto";
                  e.target.style.height = `${Math.min(e.target.scrollHeight, 160)}px`;
                }}
                onKeyDown={handleComposerKeyDown}
                placeholder={
                  channel.kind === "DM"
                    ? `Nhắn tin cho ${channelLabel}...`
                    : `Gửi tin nhắn vào #${channelLabel}...`
                }
                className="block w-full resize-none bg-transparent px-3.5 pt-3 pb-2 text-[14px] leading-relaxed text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] focus:outline-none"
              />

              <div className="flex items-center justify-between gap-2 border-t border-[var(--color-border-subtle)] px-2.5 py-1.5">
                <div className="flex items-center gap-2 text-[11px] text-[var(--color-text-muted)]">
                  <button
                    type="button"
                    onClick={handleSyncLatest}
                    title="Tải tin nhắn mới nhất"
                    className="cw-btn cw-btn-ghost !h-7 !px-2 !text-[12px]"
                  >
                    <RefreshCw size={13} />
                    <span className="hidden sm:inline">Đồng bộ mới</span>
                  </button>
                  <span className="hidden md:inline">
                    Enter để gửi · Shift + Enter xuống dòng
                  </span>
                </div>

                <div className="flex items-center gap-2.5">
                  {draft.length > 3000 && (
                    <span className="font-mono text-[11px] text-[var(--color-text-muted)]">
                      {draft.length}/4000
                    </span>
                  )}
                  <button
                    type="button"
                    disabled={!draft.trim() || sendMutation.isPending}
                    onClick={handleSend}
                    className="cw-btn cw-btn-primary cw-btn--sm !h-8"
                  >
                    {sendMutation.isPending ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <SendHorizontal size={14} />
                    )}
                    <span>Gửi</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
