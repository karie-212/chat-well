import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  Archive,
  ArrowUp,
  AtSign,
  Check,
  Clock,
  Copy,
  Hash,
  Loader2,
  Lock,
  Pencil,
  RefreshCw,
  RotateCcw,
  SendHorizontal,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { getApiErrorMessage } from "../../shared/api/httpClient";
import { useToast } from "../../shared/ui/Toast";
import {
  publishChannelMessage,
  publishTyping,
  subscribeChannelEvents,
  subscribeChannelTyping,
  useRealtimeConnectEpoch,
} from "../../shared/ws/stompClient";
import { markChannelRead, type ChannelSummary } from "../channel/channelApi";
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
  currentUserDisplayName: string;
  canModerate: boolean;
}

interface OptimisticMessage {
  clientMsgId: string;
  body: string;
  createdAt: string;
  status: "sending" | "failed";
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

export function ChatPane({
  channel,
  currentUserId,
  currentUserDisplayName,
  canModerate,
}: ChatPaneProps) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const connectEpoch = useRealtimeConnectEpoch();

  const [loadingOlder, setLoadingOlder] = useState(false);
  const [draft, setDraft] = useState("");
  const [optimisticList, setOptimisticList] = useState<OptimisticMessage[]>([]);
  const [typingUsers, setTypingUsers] = useState<Record<string, string>>({});
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const bottomRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const lastSeqRef = useRef<number>(0);
  const lastMarkedReadRef = useRef<number>(0);
  const lastTypingSentRef = useRef<number>(0);
  const initialEpochRef = useRef<number>(connectEpoch);
  const typingTimersRef = useRef<Map<string, number>>(new Map());

  const messagesQuery = useQuery({
    queryKey: ["messages", channel.id],
    queryFn: () => fetchMessages(channel.id, { limit: 40 }),
  });

  const messages = messagesQuery.data?.items ?? [];
  const hasMore = messagesQuery.data?.hasMore ?? false;
  const lastSeq = messages.length > 0 ? messages[messages.length - 1].seq : 0;

  useEffect(() => {
    lastSeqRef.current = lastSeq;
  }, [lastSeq]);

  const upsertInCache = useCallback(
    (incoming: ChatMessage[], nextHasMore?: boolean) => {
      queryClient.setQueryData<MessagePage>(["messages", channel.id], (prev) => {
        const merged = mergeBySeq(prev?.items ?? [], incoming);
        return {
          items: merged,
          hasMore: nextHasMore ?? prev?.hasMore ?? false,
          nextBeforeSeq: merged.length > 0 ? merged[0].seq : null,
          nextAfterSeq: merged.length > 0 ? merged[merged.length - 1].seq : null,
        };
      });
    },
    [channel.id, queryClient],
  );

  const catchUpAfterSeq = useCallback(
    async (afterSeq: number) => {
      try {
        const page = await fetchMessages(channel.id, { afterSeq, limit: 100 });
        if (page.items.length > 0) {
          upsertInCache(page.items);
        }
      } catch {
        // silent retry on next event or reconnect
      }
    },
    [channel.id, upsertInCache],
  );

  // Subscribe to realtime channel events + automatic seq gap detection
  useEffect(() => {
    return subscribeChannelEvents(channel.id, (event) => {
      const currentLast = lastSeqRef.current;
      if (event.kind === "CREATED" && currentLast > 0 && event.message.seq > currentLast + 1) {
        void catchUpAfterSeq(currentLast);
      }

      upsertInCache([event.message]);
      if (event.kind === "CREATED") {
        setOptimisticList((prev) =>
          prev.filter((item) => item.clientMsgId !== event.message.clientMsgId),
        );
      }
    });
  }, [channel.id, catchUpAfterSeq, upsertInCache]);

  // Automatic catch-up sync whenever WebSocket reconnects after disconnect
  useEffect(() => {
    if (connectEpoch > initialEpochRef.current && lastSeqRef.current > 0) {
      void catchUpAfterSeq(lastSeqRef.current);
    }
    initialEpochRef.current = connectEpoch;
  }, [connectEpoch, catchUpAfterSeq]);

  // Subscribe to channel typing events (Redis TTL 4s)
  useEffect(() => {
    const timers = typingTimersRef.current;
    const unsubscribe = subscribeChannelTyping(channel.id, (event) => {
      if (event.userId === currentUserId) return;

      setTypingUsers((prev) => ({ ...prev, [event.userId]: event.displayName }));

      const existingTimer = timers.get(event.userId);
      if (existingTimer !== undefined) {
        window.clearTimeout(existingTimer);
      }
      const nextTimer = window.setTimeout(() => {
        timers.delete(event.userId);
        setTypingUsers((prev) => {
          if (!(event.userId in prev)) return prev;
          const copy = { ...prev };
          delete copy[event.userId];
          return copy;
        });
      }, 4200);
      timers.set(event.userId, nextTimer);
    });

    return () => {
      unsubscribe();
      for (const timer of timers.values()) {
        window.clearTimeout(timer);
      }
      timers.clear();
    };
  }, [channel.id, currentUserId]);

  // Mark channel read up to latest visible seq & zero unread badge in sidebar
  useEffect(() => {
    if (lastSeq <= 0 || lastSeq <= lastMarkedReadRef.current) return;
    lastMarkedReadRef.current = lastSeq;

    void markChannelRead(channel.id, lastSeq)
      .then((state) => {
        queryClient.setQueryData<ChannelSummary[]>(["channels", channel.workspaceId], (prev) =>
          prev?.map((ch) =>
            ch.id === channel.id
              ? {
                  ...ch,
                  lastSeq: Math.max(ch.lastSeq, state.channelLastSeq),
                  unreadCount: state.unreadCount,
                }
              : ch,
          ),
        );
      })
      .catch(() => {
        // non-blocking read sync
      });
  }, [channel.id, channel.workspaceId, lastSeq, queryClient]);

  useEffect(() => {
    if (lastSeq > 0 || optimisticList.length > 0) {
      bottomRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [lastSeq, optimisticList.length]);

  const sendRestMutation = useMutation({
    mutationFn: ({ clientMsgId, body }: { clientMsgId: string; body: string }) =>
      sendMessage(channel.id, { clientMsgId, body }),
    onSuccess: (sent) => {
      upsertInCache([sent]);
      setOptimisticList((prev) => prev.filter((item) => item.clientMsgId !== sent.clientMsgId));
    },
    onError: (err, variables) => {
      setOptimisticList((prev) =>
        prev.map((item) =>
          item.clientMsgId === variables.clientMsgId ? { ...item, status: "failed" } : item,
        ),
      );
      toast.error(getApiErrorMessage(err, "Gửi tin nhắn thất bại"));
    },
  });

  const editMutation = useMutation({
    mutationFn: ({ id, body }: { id: string; body: string }) => editMessage(id, body),
    onSuccess: (updated) => {
      upsertInCache([updated]);
      setEditingId(null);
      setEditDraft("");
    },
    onError: (err) => {
      toast.error(getApiErrorMessage(err, "Sửa tin nhắn thất bại"));
    },
  });

  const deleteMutation = useMutation({
    mutationFn: deleteMessage,
    onSuccess: (deleted) => {
      upsertInCache([deleted]);
      if (editingId === deleted.id) {
        setEditingId(null);
      }
    },
    onError: (err) => {
      toast.error(getApiErrorMessage(err, "Xóa tin nhắn thất bại"));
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
      toast.error(getApiErrorMessage(err, "Không thể tải tin nhắn cũ"));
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
      toast.error(getApiErrorMessage(err, "Không thể làm mới tin nhắn"));
    }
  }

  function dispatchMessage(clientMsgId: string, body: string) {
    const sentOverWs = publishChannelMessage(channel.id, { clientMsgId, body });
    if (!sentOverWs) {
      sendRestMutation.mutate({ clientMsgId, body });
      return;
    }

    window.setTimeout(() => {
      setOptimisticList((prev) => {
        const stillPending = prev.some(
          (item) => item.clientMsgId === clientMsgId && item.status === "sending",
        );
        if (stillPending) {
          sendRestMutation.mutate({ clientMsgId, body });
        }
        return prev;
      });
    }, 4000);
  }

  function handleSend() {
    const trimmed = draft.trim();
    if (!trimmed || channel.archivedAt) return;

    const clientMsgId = crypto.randomUUID();
    setOptimisticList((prev) => [
      ...prev,
      { clientMsgId, body: trimmed, createdAt: new Date().toISOString(), status: "sending" },
    ]);
    setDraft("");
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
    }

    dispatchMessage(clientMsgId, trimmed);
  }

  function handleRetryOptimistic(item: OptimisticMessage) {
    setOptimisticList((prev) =>
      prev.map((m) => (m.clientMsgId === item.clientMsgId ? { ...m, status: "sending" } : m)),
    );
    dispatchMessage(item.clientMsgId, item.body);
  }

  function handleComposerKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  }

  function handleDraftChange(value: string) {
    setDraft(value);
    if (value.trim() && !channel.archivedAt) {
      const now = Date.now();
      if (now - lastTypingSentRef.current >= 2500) {
        lastTypingSentRef.current = now;
        publishTyping(channel.id);
      }
    }
  }

  function handleCopy(msg: ChatMessage) {
    navigator.clipboard?.writeText(msg.body);
    setCopiedId(msg.id);
    setTimeout(() => setCopiedId((prev) => (prev === msg.id ? null : prev)), 1500);
  }

  const channelLabel =
    channel.kind === "DM" ? channel.dmPeer?.displayName ?? "DM" : channel.name ?? "";
  const activeTyperNames = Object.values(typingUsers);

  return (
    <div className="flex h-full min-h-0 flex-col bg-[var(--color-bg-page)]">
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
                  : `Đây là khởi đầu của kênh ${channelLabel}. Tin nhắn được đồng bộ realtime và tự động tải bù khi nối lại.`}
              </p>
            </div>
          )}

          {messagesQuery.isLoading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-[13px] text-[var(--color-text-muted)]">
              <Loader2 size={16} className="animate-spin" />
              <span>Đang tải lịch sử tin nhắn...</span>
            </div>
          ) : messages.length === 0 && optimisticList.length === 0 ? (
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

              {optimisticList.map((opt) => (
                <article
                  key={opt.clientMsgId}
                  className="mt-2 flex gap-3 rounded-[8px] px-2.5 pt-2 pb-1.5 opacity-75"
                >
                  <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] border border-[var(--color-border-default)] bg-[var(--color-avatar-bg)] text-[12px] font-bold text-[var(--color-avatar-fg)]">
                    {getInitials(currentUserDisplayName)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="mb-0.5 flex items-center gap-2">
                      <span className="text-[14px] font-semibold text-[var(--color-text-primary)]">
                        {currentUserDisplayName}
                      </span>
                      {opt.status === "sending" ? (
                        <span className="inline-flex items-center gap-1 text-[11px] text-[var(--color-text-muted)]">
                          <Clock size={11} />
                          <span>Đang gửi...</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[11px] text-[var(--color-danger-soft-fg)]">
                          <AlertCircle size={11} />
                          <span>Gửi lỗi</span>
                          <button
                            type="button"
                            onClick={() => handleRetryOptimistic(opt)}
                            className="ml-1 inline-flex items-center gap-1 underline"
                          >
                            <RotateCcw size={11} />
                            <span>Thử lại</span>
                          </button>
                        </span>
                      )}
                    </div>
                    <p className="whitespace-pre-wrap break-words text-[14px] leading-[1.55] text-[var(--color-text-primary)]">
                      {opt.body}
                    </p>
                  </div>
                </article>
              ))}
            </div>
          )}

          <div ref={bottomRef} />
        </div>
      </div>

      <div className="shrink-0 border-t border-[var(--color-border-default)] bg-[var(--color-bg-surface)] px-4 py-3 sm:px-6">
        <div className="mx-auto max-w-4xl">
          {activeTyperNames.length > 0 && (
            <div className="mb-1.5 flex items-center gap-1.5 px-1 text-[12px] text-[var(--color-text-muted)]">
              <span className="inline-flex gap-0.5">
                <span className="h-1 w-1 animate-bounce rounded-full bg-[var(--color-text-muted)] [animation-delay:-0.2s]" />
                <span className="h-1 w-1 animate-bounce rounded-full bg-[var(--color-text-muted)] [animation-delay:-0.1s]" />
                <span className="h-1 w-1 animate-bounce rounded-full bg-[var(--color-text-muted)]" />
              </span>
              <span>
                {activeTyperNames.length === 1
                  ? `${activeTyperNames[0]} đang nhập...`
                  : `${activeTyperNames.slice(0, 2).join(", ")} đang nhập...`}
              </span>
            </div>
          )}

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
                  handleDraftChange(e.target.value);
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
                    disabled={!draft.trim()}
                    onClick={handleSend}
                    className="cw-btn cw-btn-primary cw-btn--sm !h-8"
                  >
                    <SendHorizontal size={14} />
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
