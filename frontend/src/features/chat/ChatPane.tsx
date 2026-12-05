import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  Archive,
  ArrowDown,
  ArrowUp,
  AtSign,
  Bookmark,
  Check,
  Clock,
  Copy,
  CornerDownRight,
  Hash,
  Loader2,
  Lock,
  Mail,
  MessageSquareText,
  Pencil,
  Pin,
  PinOff,
  RefreshCw,
  RotateCcw,
  SendHorizontal,
  Smile,
  SmilePlus,
  Timer,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { getApiErrorMessage } from "../../shared/api/httpClient";
import { useToast } from "../../shared/ui/Toast";
import {
  publishChannelMessage,
  publishTyping,
  subscribeChannelEvents,
  subscribeChannelTyping,
  useRealtimeConnectEpoch,
} from "../../shared/ws/stompClient";
import {
  markChannelRead,
  markChannelUnread,
  type ChannelSummary,
  type UserPresence,
} from "../channel/channelApi";
import { getPresenceDotClass, getPresenceLabel } from "../workspace/PresenceStatusMenu";
import type { MemberSummary } from "../workspace/workspaceApi";
import { getInitials } from "../workspace/workspaceUtils";
import { clearChannelDraft, getChannelDraft, saveChannelDraft } from "./draftStorage";
import { EmojiPickerPopover } from "./EmojiPickerPopover";
import { LinkPreviewCard } from "./LinkPreviewCard";
import {
  addBookmark,
  addReaction,
  deleteMessage,
  editMessage,
  fetchMessages,
  pinMessage,
  removeBookmark,
  removeReaction,
  sendMessage,
  unpinMessage,
  type ChatMessage,
  type MessagePage,
} from "./messageApi";
import { extractFirstUrl } from "./markdownParser";
import { MessageMarkdown } from "./MessageMarkdown";

interface ChatPaneProps {
  channel: ChannelSummary;
  currentUserId: string;
  currentUserDisplayName: string;
  canModerate: boolean;
  members: MemberSummary[];
  channels: ChannelSummary[];
  presences: Map<string, UserPresence>;
  onOpenThread: (messageId: string) => void;
}

interface OptimisticMessage {
  clientMsgId: string;
  body: string;
  createdAt: string;
  status: "sending" | "failed";
}

interface AutocompleteTrigger {
  kind: "@" | "#";
  query: string;
  startIndex: number;
  endIndex: number;
}

interface AutocompleteOption {
  key: string;
  label: string;
  sublabel: string;
  insertText: string;
}

function normalizeSearch(input: string): string {
  return input
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function toMentionHandle(member: MemberSummary): string {
  const local = member.email.split("@")[0] ?? member.displayName;
  return local.replace(/[^a-zA-Z0-9_.-]/g, "") || member.displayName.replace(/\s+/g, "_");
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

function mergeBySeq(
  existing: ChatMessage[],
  incoming: ChatMessage[],
  preserveBookmarked = false,
): ChatMessage[] {
  const map = new Map<number, ChatMessage>();
  for (const m of existing) map.set(m.seq, m);
  for (const m of incoming) {
    const prev = map.get(m.seq);
    map.set(
      m.seq,
      preserveBookmarked && prev ? { ...m, bookmarked: prev.bookmarked } : m,
    );
  }
  return Array.from(map.values()).sort((a, b) => a.seq - b.seq);
}

function detectAutocomplete(value: string, cursorPos: number): AutocompleteTrigger | null {
  const before = value.slice(0, cursorPos);
  const match = before.match(/(?:^|\s)([@#])([^\s@#]*)$/);
  if (!match) return null;
  const kind = match[1] as "@" | "#";
  const query = match[2] ?? "";
  const startIndex = cursorPos - query.length - 1;
  return { kind, query, startIndex, endIndex: cursorPos };
}

function formatSlowmode(seconds: number): string {
  if (seconds < 60) return `${seconds} giây`;
  if (seconds < 3600) return `${Math.floor(seconds / 60)} phút`;
  return `${Math.floor(seconds / 3600)} giờ`;
}

export function ChatPane({
  channel,
  currentUserId,
  currentUserDisplayName,
  canModerate,
  members,
  channels,
  presences,
  onOpenThread,
}: ChatPaneProps) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const connectEpoch = useRealtimeConnectEpoch();

  const [loadingOlder, setLoadingOlder] = useState(false);
  const [draft, setDraft] = useState(() => getChannelDraft(channel.id));
  const [optimisticList, setOptimisticList] = useState<OptimisticMessage[]>([]);
  const [typingUsers, setTypingUsers] = useState<Record<string, string>>({});
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const [showEditEmojiPicker, setShowEditEmojiPicker] = useState(false);
  const [editEmojiPlacement, setEditEmojiPlacement] = useState<"top" | "bottom">("top");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [reactionPickerMsgId, setReactionPickerMsgId] = useState<string | null>(null);
  const [reactionPickerPlacement, setReactionPickerPlacement] = useState<"top" | "bottom">("bottom");
  const [autocomplete, setAutocomplete] = useState<AutocompleteTrigger | null>(null);
  const [autocompleteIdx, setAutocompleteIdx] = useState(0);
  const [isNearBottom, setIsNearBottom] = useState(true);
  const [unreadDividerAfterSeq, setUnreadDividerAfterSeq] = useState<number | null>(() =>
    channel.unreadCount > 0 ? channel.lastReadSeq : null,
  );
  const [slowmodeUntil, setSlowmodeUntil] = useState<number>(0);
  const [nowTick, setNowTick] = useState<number>(() => Date.now());

  const bottomRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const editTextareaRef = useRef<HTMLTextAreaElement>(null);
  const lastSeqRef = useRef<number>(0);
  const lastMarkedReadRef = useRef<number>(0);
  const suppressAutoReadRef = useRef<boolean>(false);
  const initialScrolledRef = useRef<boolean>(false);
  const isNearBottomRef = useRef<boolean>(true);
  const lastTypingSentRef = useRef<number>(0);
  const initialEpochRef = useRef<number>(connectEpoch);
  const typingTimersRef = useRef<Map<string, number>>(new Map());

  const messagesQuery = useQuery({
    queryKey: ["messages", channel.id],
    queryFn: () => fetchMessages(channel.id, { limit: 40 }),
  });

  const messages = useMemo(() => messagesQuery.data?.items ?? [], [messagesQuery.data?.items]);
  const hasMore = messagesQuery.data?.hasMore ?? false;
  const lastSeq = messages.length > 0 ? messages[messages.length - 1].seq : 0;

  useEffect(() => {
    lastSeqRef.current = lastSeq;
  }, [lastSeq]);

  // Auto-size textarea on mount if restored from saved draft
  useEffect(() => {
    const el = textareaRef.current;
    if (el && el.value) {
      el.style.height = "auto";
      el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
    }
  }, []);

  const resizeEditTextarea = useCallback((el: HTMLTextAreaElement | null) => {
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
  }, []);

  // Focus edit textarea at end of text, auto-size, and keep edit card in view
  useEffect(() => {
    if (!editingId) return;
    const el = editTextareaRef.current;
    if (!el) return;
    el.focus();
    const len = el.value.length;
    el.setSelectionRange(len, len);
    resizeEditTextarea(el);
    el.closest("article")?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [editingId, resizeEditTextarea]);

  // Tick slowmode countdown timer only while active
  useEffect(() => {
    if (slowmodeUntil <= Date.now()) return;
    const id = window.setInterval(() => {
      const now = Date.now();
      setNowTick(now);
      if (now >= slowmodeUntil) {
        window.clearInterval(id);
      }
    }, 500);
    return () => window.clearInterval(id);
  }, [slowmodeUntil]);

  const slowmodeRemainingSec =
    !canModerate && channel.slowmodeSeconds > 0 && slowmodeUntil > nowTick
      ? Math.ceil((slowmodeUntil - nowTick) / 1000)
      : 0;

  const upsertInCache = useCallback(
    (incoming: ChatMessage[], nextHasMore?: boolean, preserveBookmarked = false) => {
      queryClient.setQueryData<MessagePage>(["messages", channel.id], (prev) => {
        const merged = mergeBySeq(prev?.items ?? [], incoming, preserveBookmarked);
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

  useEffect(() => {
    return subscribeChannelEvents(channel.id, (event) => {
      const currentLast = lastSeqRef.current;
      if (event.kind === "CREATED" && currentLast > 0 && event.message.seq > currentLast + 1) {
        void catchUpAfterSeq(currentLast);
      }

      queryClient.setQueryData<MessagePage>(["messages", channel.id], (prev) => {
        const existingItems = prev?.items ?? [];
        const prevEntry = existingItems.find((item) => item.id === event.message.id);
        let merged = mergeBySeq(existingItems, [event.message], true);

        if (event.kind === "CREATED" && event.message.parentId && !prevEntry) {
          merged = merged.map((item) =>
            item.id === event.message.parentId
              ? {
                  ...item,
                  replyCount: (item.replyCount ?? 0) + 1,
                  lastReplyAt: event.message.createdAt,
                }
              : item,
          );
        } else if (
          event.kind === "DELETED" &&
          event.message.parentId &&
          prevEntry &&
          !prevEntry.deletedAt
        ) {
          merged = merged.map((item) =>
            item.id === event.message.parentId
              ? { ...item, replyCount: Math.max(0, (item.replyCount ?? 0) - 1) }
              : item,
          );
        }

        return {
          items: merged,
          hasMore: prev?.hasMore ?? false,
          nextBeforeSeq: merged.length > 0 ? merged[0].seq : null,
          nextAfterSeq: merged.length > 0 ? merged[merged.length - 1].seq : null,
        };
      });

      if (event.kind === "CREATED") {
        setOptimisticList((prev) =>
          prev.filter((item) => item.clientMsgId !== event.message.clientMsgId),
        );
        if ((event.message.mentionedUserIds ?? []).includes(currentUserId)) {
          queryClient.invalidateQueries({ queryKey: ["mentions"] });
        }
      }
      if (event.kind === "PIN_UPDATED" || event.kind === "DELETED" || event.kind === "EDITED") {
        queryClient.invalidateQueries({ queryKey: ["pins", channel.id] });
      }
      if (event.kind === "DELETED" || event.kind === "EDITED") {
        queryClient.invalidateQueries({ queryKey: ["bookmarks"] });
        queryClient.invalidateQueries({ queryKey: ["mentions"] });
      }
    });
  }, [channel.id, currentUserId, catchUpAfterSeq, queryClient]);

  useEffect(() => {
    if (connectEpoch > initialEpochRef.current && lastSeqRef.current > 0) {
      void catchUpAfterSeq(lastSeqRef.current);
    }
    initialEpochRef.current = connectEpoch;
  }, [connectEpoch, catchUpAfterSeq]);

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

  const syncChannelReadState = useCallback(
    (state: { lastReadSeq: number; channelLastSeq: number; unreadCount: number }) => {
      queryClient.setQueryData<ChannelSummary[]>(["channels", channel.workspaceId], (prev) =>
        prev?.map((ch) =>
          ch.id === channel.id
            ? {
                ...ch,
                lastSeq: Math.max(ch.lastSeq, state.channelLastSeq),
                lastReadSeq: state.lastReadSeq,
                unreadCount: state.unreadCount,
              }
            : ch,
        ),
      );
    },
    [channel.id, channel.workspaceId, queryClient],
  );

  // Mark channel read up to latest visible seq unless user explicitly marked unread
  useEffect(() => {
    if (suppressAutoReadRef.current) return;
    if (lastSeq <= 0 || lastSeq <= lastMarkedReadRef.current) return;
    if (initialScrolledRef.current && !isNearBottomRef.current) return;
    lastMarkedReadRef.current = lastSeq;

    void markChannelRead(channel.id, lastSeq)
      .then(syncChannelReadState)
      .catch(() => {
        // non-blocking read sync
      });
  }, [channel.id, lastSeq, syncChannelReadState]);

  useEffect(() => {
    if (lastSeq === 0 && optimisticList.length === 0) return;
    if (!initialScrolledRef.current) {
      initialScrolledRef.current = true;
      bottomRef.current?.scrollIntoView({ behavior: "auto" });
      return;
    }
    if (isNearBottomRef.current || optimisticList.length > 0) {
      bottomRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [lastSeq, optimisticList.length]);

  const sendRestMutation = useMutation({
    mutationFn: ({ clientMsgId, body }: { clientMsgId: string; body: string }) =>
      sendMessage(channel.id, { clientMsgId, body }),
    onSuccess: (sent) => {
      upsertInCache([sent]);
      setOptimisticList((prev) => prev.filter((item) => item.clientMsgId !== sent.clientMsgId));
      if (!canModerate && channel.slowmodeSeconds > 0) {
        const until = Date.now() + channel.slowmodeSeconds * 1000;
        setSlowmodeUntil(until);
        setNowTick(Date.now());
      }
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
      setShowEditEmojiPicker(false);
      requestAnimationFrame(() => textareaRef.current?.focus());
    },
    onError: (err) => {
      toast.error(getApiErrorMessage(err, "Sửa tin nhắn thất bại"));
    },
  });

  const deleteMutation = useMutation({
    mutationFn: deleteMessage,
    onSuccess: (deleted) => {
      queryClient.setQueryData<MessagePage>(["messages", channel.id], (prev) => {
        if (!prev) return prev;
        const prevEntry = prev.items.find((m) => m.id === deleted.id);
        const shouldDecrementParent =
          Boolean(deleted.parentId) && Boolean(prevEntry) && !prevEntry?.deletedAt;
        const nextItems = prev.items.map((m) => {
          if (m.id === deleted.id) return deleted;
          if (shouldDecrementParent && m.id === deleted.parentId) {
            return { ...m, replyCount: Math.max(0, (m.replyCount ?? 0) - 1) };
          }
          return m;
        });
        return { ...prev, items: nextItems };
      });
      queryClient.invalidateQueries({ queryKey: ["pins", channel.id] });
      queryClient.invalidateQueries({ queryKey: ["bookmarks"] });
      queryClient.invalidateQueries({ queryKey: ["mentions"] });
      if (editingId === deleted.id) {
        setEditingId(null);
        setEditDraft("");
        setShowEditEmojiPicker(false);
      }
    },
    onError: (err) => {
      toast.error(getApiErrorMessage(err, "Xóa tin nhắn thất bại"));
    },
  });

  const markUnreadMutation = useMutation({
    mutationFn: (fromSeq: number) => markChannelUnread(channel.id, fromSeq),
    onSuccess: (state) => {
      suppressAutoReadRef.current = true;
      lastMarkedReadRef.current = state.lastReadSeq;
      setUnreadDividerAfterSeq(state.lastReadSeq);
      syncChannelReadState(state);
      toast.success("Đã đánh dấu chưa đọc từ tin nhắn này");
    },
    onError: (err) => {
      toast.error(getApiErrorMessage(err, "Không thể đánh dấu chưa đọc"));
    },
  });

  const reactionMutation = useMutation({
    mutationFn: ({
      messageId,
      emoji,
      hasReacted,
    }: {
      messageId: string;
      emoji: string;
      hasReacted: boolean;
    }) => (hasReacted ? removeReaction(messageId, emoji) : addReaction(messageId, emoji)),
    onSuccess: (updated) => {
      setReactionPickerMsgId(null);
      upsertInCache([updated]);
    },
    onError: (err) => {
      toast.error(getApiErrorMessage(err, "Cập nhật biểu cảm thất bại"));
    },
  });

  const pinMutation = useMutation({
    mutationFn: ({ messageId, pinned }: { messageId: string; pinned: boolean }) =>
      pinned ? unpinMessage(channel.id, messageId).then(() => null) : pinMessage(channel.id, messageId),
    onSuccess: (pinItem, vars) => {
      if (pinItem) {
        upsertInCache([pinItem.message]);
        toast.success("Đã ghim tin nhắn vào kênh");
      } else {
        queryClient.setQueryData<MessagePage>(["messages", channel.id], (prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            items: prev.items.map((m) => (m.id === vars.messageId ? { ...m, pinned: false } : m)),
          };
        });
        toast.success("Đã bỏ ghim tin nhắn");
      }
      queryClient.invalidateQueries({ queryKey: ["pins", channel.id] });
    },
    onError: (err) => {
      toast.error(getApiErrorMessage(err, "Thao tác ghim thất bại"));
    },
  });

  const bookmarkMutation = useMutation({
    mutationFn: ({ messageId, bookmarked }: { messageId: string; bookmarked: boolean }) =>
      bookmarked ? removeBookmark(messageId).then(() => null) : addBookmark(messageId),
    onSuccess: (updated, vars) => {
      if (updated) {
        upsertInCache([updated]);
        toast.success("Đã lưu tin nhắn vào bookmark");
      } else {
        queryClient.setQueryData<MessagePage>(["messages", channel.id], (prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            items: prev.items.map((m) =>
              m.id === vars.messageId ? { ...m, bookmarked: false } : m,
            ),
          };
        });
        toast.success("Đã bỏ lưu tin nhắn");
      }
      queryClient.invalidateQueries({ queryKey: ["bookmarks"] });
    },
    onError: (err) => {
      toast.error(getApiErrorMessage(err, "Thao tác bookmark thất bại"));
    },
  });

  const messageById = useMemo(() => {
    const map = new Map<string, ChatMessage>();
    for (const m of messages) map.set(m.id, m);
    return map;
  }, [messages]);

  const autocompleteOptions = useMemo<AutocompleteOption[]>(() => {
    if (!autocomplete) return [];
    const q = normalizeSearch(autocomplete.query);
    if (autocomplete.kind === "@") {
      return members
        .filter((m) => {
          const handle = toMentionHandle(m);
          return (
            !q ||
            normalizeSearch(m.displayName).includes(q) ||
            normalizeSearch(handle).includes(q)
          );
        })
        .slice(0, 6)
        .map((m) => {
          const handle = toMentionHandle(m);
          return {
            key: `u:${m.userId}`,
            label: m.displayName,
            sublabel: `@${handle}`,
            insertText: `@${handle} `,
          };
        });
    }
    return channels
      .filter((c) => c.kind !== "DM" && c.name && (!q || normalizeSearch(c.name).includes(q)))
      .slice(0, 6)
      .map((c) => ({
        key: `c:${c.id}`,
        label: `#${c.name}`,
        sublabel: c.category ?? (c.kind === "PRIVATE" ? "Kênh riêng tư" : "Kênh công khai"),
        insertText: `#${c.name} `,
      }));
  }, [autocomplete, members, channels]);

  function handleListScroll() {
    const el = listRef.current;
    if (!el) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 140;
    isNearBottomRef.current = nearBottom;
    setIsNearBottom(nearBottom);
  }

  function handleJumpToBottom() {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
    isNearBottomRef.current = true;
    setIsNearBottom(true);
    if (suppressAutoReadRef.current && lastSeq > 0) {
      suppressAutoReadRef.current = false;
      setUnreadDividerAfterSeq(null);
      lastMarkedReadRef.current = lastSeq;
      void markChannelRead(channel.id, lastSeq).then(syncChannelReadState).catch(() => {});
    }
  }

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
    // When slowmode applies to regular members, use REST so 429 feedback is immediate
    if (channel.slowmodeSeconds > 0 && !canModerate) {
      sendRestMutation.mutate({ clientMsgId, body });
      return;
    }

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
    if (slowmodeRemainingSec > 0) {
      toast.error(`Chế độ chậm đang bật — vui lòng chờ ${slowmodeRemainingSec} giây`);
      return;
    }

    suppressAutoReadRef.current = false;
    setUnreadDividerAfterSeq(null);
    setAutocomplete(null);
    setShowEmojiPicker(false);

    const clientMsgId = crypto.randomUUID();
    setOptimisticList((prev) => [
      ...prev,
      { clientMsgId, body: trimmed, createdAt: new Date().toISOString(), status: "sending" },
    ]);
    setDraft("");
    clearChannelDraft(channel.id);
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

  function applyAutocomplete(option: AutocompleteOption) {
    if (!autocomplete) return;
    const next =
      draft.slice(0, autocomplete.startIndex) + option.insertText + draft.slice(autocomplete.endIndex);
    const nextCursor = autocomplete.startIndex + option.insertText.length;
    setDraft(next);
    saveChannelDraft(channel.id, next);
    setAutocomplete(null);
    setAutocompleteIdx(0);
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(nextCursor, nextCursor);
      }
    });
  }

  function insertEmoji(emoji: string) {
    const el = textareaRef.current;
    const start = el?.selectionStart ?? draft.length;
    const end = el?.selectionEnd ?? draft.length;
    const next = draft.slice(0, start) + emoji + draft.slice(end);
    setDraft(next);
    saveChannelDraft(channel.id, next);
    setShowEmojiPicker(false);
    requestAnimationFrame(() => {
      if (el) {
        const pos = start + emoji.length;
        el.focus();
        el.setSelectionRange(pos, pos);
      }
    });
  }

  function startEditing(msg: ChatMessage) {
    if (editMutation.isPending) return;
    setEditingId(msg.id);
    setEditDraft(msg.body);
    setShowEditEmojiPicker(false);
  }

  function cancelEditing() {
    setEditingId(null);
    setEditDraft("");
    setShowEditEmojiPicker(false);
    requestAnimationFrame(() => textareaRef.current?.focus());
  }

  function handleSaveEdit(msg: ChatMessage) {
    if (editMutation.isPending) return;
    const trimmed = editDraft.trim();
    if (!trimmed) return;
    if (trimmed === msg.body.trim()) {
      cancelEditing();
      return;
    }
    editMutation.mutate({ id: msg.id, body: trimmed });
  }

  function handleEditKeyDown(e: KeyboardEvent<HTMLTextAreaElement>, msg: ChatMessage) {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Escape") {
      e.preventDefault();
      if (showEditEmojiPicker) {
        setShowEditEmojiPicker(false);
        return;
      }
      if (!editMutation.isPending) {
        cancelEditing();
      }
      return;
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSaveEdit(msg);
    }
  }

  function insertEditEmoji(emoji: string) {
    const el = editTextareaRef.current;
    const start = el?.selectionStart ?? editDraft.length;
    const end = el?.selectionEnd ?? editDraft.length;
    const next = editDraft.slice(0, start) + emoji + editDraft.slice(end);
    setEditDraft(next);
    setShowEditEmojiPicker(false);
    requestAnimationFrame(() => {
      if (el) {
        const pos = start + emoji.length;
        el.focus();
        el.setSelectionRange(pos, pos);
        resizeEditTextarea(el);
      }
    });
  }

  function handleComposerKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (autocomplete && autocompleteOptions.length > 0) {
      const safeIdx = Math.min(autocompleteIdx, autocompleteOptions.length - 1);
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setAutocompleteIdx((i) => (i + 1) % autocompleteOptions.length);
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setAutocompleteIdx((i) => (i - 1 + autocompleteOptions.length) % autocompleteOptions.length);
        return;
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        applyAutocomplete(autocompleteOptions[safeIdx]);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setAutocomplete(null);
        return;
      }
    }

    // Discord/Slack shortcut: ArrowUp on empty composer edits your last message
    if (e.key === "ArrowUp" && draft.trim() === "" && !channel.archivedAt) {
      for (let i = messages.length - 1; i >= 0; i--) {
        const m = messages[i];
        if (m.senderId === currentUserId && !m.deletedAt) {
          e.preventDefault();
          startEditing(m);
          return;
        }
      }
    }

    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  }

  function handleDraftChange(value: string, cursorPos: number) {
    setDraft(value);
    saveChannelDraft(channel.id, value);
    const trigger = detectAutocomplete(value, cursorPos);
    setAutocomplete(trigger);
    setAutocompleteIdx(0);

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
  const firstUnreadMsgId = useMemo(() => {
    if (unreadDividerAfterSeq === null) return null;
    const found = messages.find((m) => m.seq > unreadDividerAfterSeq);
    return found?.id ?? null;
  }, [messages, unreadDividerAfterSeq]);

  return (
    <div className="relative flex h-full min-h-0 flex-col bg-[var(--color-bg-page)]">
      <div
        ref={listRef}
        onScroll={handleListScroll}
        className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6"
      >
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
                {channel.topic
                  ? channel.topic
                  : channel.kind === "DM"
                    ? `Đây là khởi đầu cuộc trò chuyện trực tiếp giữa bạn và ${channelLabel}.`
                    : `Đây là khởi đầu của kênh ${channelLabel}. Tin nhắn được đồng bộ realtime và hỗ trợ Markdown.`}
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
                const showUnreadDivider = firstUnreadMsgId === msg.id;
                const grouped =
                  !showDateDivider &&
                  !showUnreadDivider &&
                  !msg.pinned &&
                  !msg.parentId &&
                  shouldGroupWithPrevious(prev, msg);
                const isOwn = msg.senderId === currentUserId;
                const isDeleted = Boolean(msg.deletedAt);
                const isEditing = editingId === msg.id;
                const trimmedEdit = isEditing ? editDraft.trim() : "";
                const canSaveEdit =
                  isEditing &&
                  trimmedEdit.length > 0 &&
                  trimmedEdit !== msg.body.trim() &&
                  !editMutation.isPending;
                const previewUrl = !isDeleted ? extractFirstUrl(msg.body) : null;
                const senderPresence = presences.get(msg.senderId);
                const reactions = msg.reactions ?? [];
                const isMentionedMe =
                  !isDeleted && (msg.mentionedUserIds ?? []).includes(currentUserId);
                const parentMsg = msg.parentId ? messageById.get(msg.parentId) : undefined;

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

                    {showUnreadDivider && (
                      <div className="my-3 flex items-center gap-2.5">
                        <div className="h-px flex-1 bg-[var(--color-danger)]/60" />
                        <span className="rounded-full bg-[var(--color-danger)] px-2.5 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-white">
                          Tin mới
                        </span>
                        <div className="h-px flex-1 bg-[var(--color-danger)]/60" />
                      </div>
                    )}

                    <article
                      className={`group relative flex gap-3 rounded-[8px] px-2.5 transition ${
                        isEditing
                          ? `bg-[var(--color-brand-soft)]/60 ${grouped ? "my-1 py-2" : "mt-2.5 py-2.5"}`
                          : `${
                              isMentionedMe
                                ? "border-l-2 border-[var(--color-action-primary)] bg-[var(--color-brand-soft)]/35 hover:bg-[var(--color-brand-soft)]/50"
                                : "hover:bg-[var(--color-neutral-100)]"
                            } ${grouped ? "py-1" : "mt-2.5 pt-2 pb-1.5"}`
                      }`}
                    >
                      {grouped ? (
                        <div className="flex w-9 shrink-0 items-start justify-end pt-0.5">
                          <span
                            className={`font-mono text-[10px] text-[var(--color-text-muted)] transition ${
                              isEditing ? "opacity-75" : "opacity-0 group-hover:opacity-100"
                            }`}
                          >
                            {formatTime(msg.createdAt)}
                          </span>
                        </div>
                      ) : (
                        <div className="relative mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] border border-[var(--color-border-default)] bg-[var(--color-avatar-bg)] text-[12px] font-bold text-[var(--color-avatar-fg)]">
                          {getInitials(msg.senderDisplayName)}
                          {senderPresence && (
                            <span
                              title={getPresenceLabel(senderPresence.status)}
                              className={`absolute -right-0.5 -bottom-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-[var(--color-bg-page)] ${getPresenceDotClass(
                                senderPresence.status,
                              )}`}
                            />
                          )}
                        </div>
                      )}

                      <div className="min-w-0 flex-1">
                        {msg.parentId && (
                          <button
                            type="button"
                            onClick={() => onOpenThread(msg.parentId!)}
                            className="mb-1 inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-[5px] bg-[var(--color-neutral-100)] px-2 py-0.5 text-[11.5px] text-[var(--color-text-muted)] transition hover:text-[var(--color-text-primary)]"
                          >
                            <CornerDownRight size={11} className="shrink-0" />
                            <span className="truncate">
                              {parentMsg
                                ? `Trả lời ${parentMsg.senderDisplayName}: ${
                                    parentMsg.deletedAt
                                      ? "Tin nhắn đã bị xóa"
                                      : parentMsg.body.slice(0, 60)
                                  }`
                                : "Trả lời trong thread"}
                            </span>
                          </button>
                        )}

                        {!grouped && (
                          <div className="mb-0.5 flex flex-wrap items-baseline gap-2">
                            <span className="text-[14px] font-semibold text-[var(--color-text-primary)]">
                              {msg.senderDisplayName}
                            </span>
                            {senderPresence?.customEmoji && (
                              <span
                                title={senderPresence.customText ?? undefined}
                                className="text-[12px]"
                              >
                                {senderPresence.customEmoji}
                              </span>
                            )}
                            <span className="text-[11px] text-[var(--color-text-muted)]">
                              {formatTime(msg.createdAt)}
                            </span>
                            <span className="font-mono text-[10px] text-[var(--color-text-muted)] opacity-60">
                              #{msg.seq}
                            </span>
                            {msg.pinned && !isDeleted && (
                              <span className="inline-flex items-center gap-1 rounded-[4px] bg-[var(--color-neutral-100)] px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--color-text-secondary)]">
                                <Pin size={10} />
                                <span>Đã ghim</span>
                              </span>
                            )}
                            {isEditing && (
                              <span className="rounded-[4px] bg-[var(--color-brand-soft)] px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--color-brand-soft-fg)]">
                                Đang sửa
                              </span>
                            )}
                          </div>
                        )}

                        {isEditing ? (
                          <div className="mt-1 rounded-[10px] border border-[var(--color-action-primary)]/55 bg-[var(--color-bg-surface)] shadow-xs transition focus-within:border-[var(--color-action-primary)] focus-within:ring-2 focus-within:ring-[var(--color-action-primary)]/15">
                            <textarea
                              ref={editTextareaRef}
                              value={editDraft}
                              onChange={(e) => {
                                setEditDraft(e.target.value);
                                resizeEditTextarea(e.target);
                              }}
                              onKeyDown={(e) => handleEditKeyDown(e, msg)}
                              rows={1}
                              maxLength={4000}
                              readOnly={editMutation.isPending}
                              placeholder="Nhập nội dung tin nhắn..."
                              aria-label="Chỉnh sửa tin nhắn"
                              className="block max-h-[220px] w-full resize-none overflow-y-auto bg-transparent px-3 pt-2.5 pb-2 text-[14px] leading-relaxed text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] focus:outline-none read-only:opacity-65"
                            />

                            <div className="flex flex-wrap items-center justify-between gap-2 rounded-b-[10px] border-t border-[var(--color-border-subtle)] bg-[var(--color-neutral-50)]/60 px-2 py-1.5">
                              <div className="relative flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={editMutation.isPending}
                                  onMouseDown={(e) => e.stopPropagation()}
                                  onClick={(e) => {
                                    const listTop = listRef.current?.getBoundingClientRect().top ?? 0;
                                    const btnTop = e.currentTarget.getBoundingClientRect().top;
                                    setEditEmojiPlacement(btnTop - listTop < 260 ? "bottom" : "top");
                                    setShowEditEmojiPicker((v) => !v);
                                  }}
                                  title="Chèn emoji"
                                  aria-label="Chèn emoji"
                                  className="cw-btn cw-btn-ghost !h-7 !w-7 !p-0"
                                >
                                  <Smile size={15} />
                                </button>

                                {showEditEmojiPicker && (
                                  <EmojiPickerPopover
                                    placement={editEmojiPlacement}
                                    onSelect={insertEditEmoji}
                                    onClose={() => setShowEditEmojiPicker(false)}
                                  />
                                )}

                                <span className="hidden items-center gap-1 text-[11px] text-[var(--color-text-muted)] sm:inline-flex">
                                  <kbd className="rounded-[4px] border border-[var(--color-border-default)] bg-[var(--color-bg-surface)] px-1 py-0.5 font-mono text-[10px] leading-none text-[var(--color-text-secondary)]">
                                    Esc
                                  </kbd>
                                  <span>hủy</span>
                                  <span className="opacity-50">·</span>
                                  <kbd className="rounded-[4px] border border-[var(--color-border-default)] bg-[var(--color-bg-surface)] px-1 py-0.5 font-mono text-[10px] leading-none text-[var(--color-text-secondary)]">
                                    Enter
                                  </kbd>
                                  <span>lưu</span>
                                  <span className="hidden opacity-50 md:inline">·</span>
                                  <kbd className="hidden rounded-[4px] border border-[var(--color-border-default)] bg-[var(--color-bg-surface)] px-1 py-0.5 font-mono text-[10px] leading-none text-[var(--color-text-secondary)] md:inline">
                                    Shift+Enter
                                  </kbd>
                                  <span className="hidden md:inline">xuống dòng</span>
                                </span>
                              </div>

                              <div className="ml-auto flex items-center gap-1.5">
                                {editDraft.length > 3000 && (
                                  <span
                                    className={`font-mono text-[11px] ${
                                      editDraft.length >= 3900
                                        ? "text-[var(--color-danger)]"
                                        : "text-[var(--color-text-muted)]"
                                    }`}
                                  >
                                    {editDraft.length}/4000
                                  </span>
                                )}
                                <button
                                  type="button"
                                  disabled={editMutation.isPending}
                                  onClick={cancelEditing}
                                  className="cw-btn cw-btn-ghost cw-btn--sm !h-7 !px-2.5 !text-[12px]"
                                >
                                  Hủy
                                </button>
                                <button
                                  type="button"
                                  disabled={!canSaveEdit}
                                  onClick={() => handleSaveEdit(msg)}
                                  className="cw-btn cw-btn-primary cw-btn--sm !h-7 !px-3 !text-[12px]"
                                >
                                  {editMutation.isPending ? (
                                    <>
                                      <Loader2 size={12} className="animate-spin" />
                                      <span>Đang lưu...</span>
                                    </>
                                  ) : (
                                    <>
                                      <Check size={13} />
                                      <span>Lưu</span>
                                    </>
                                  )}
                                </button>
                              </div>
                            </div>
                          </div>
                        ) : isDeleted ? (
                          <p className="flex items-center gap-1.5 text-[13px] italic text-[var(--color-text-muted)]">
                            <Trash2 size={13} className="opacity-70" />
                            <span>Tin nhắn đã bị xóa</span>
                          </p>
                        ) : (
                          <>
                            <MessageMarkdown body={msg.body} edited={Boolean(msg.editedAt)} />
                            {previewUrl && <LinkPreviewCard url={previewUrl} />}

                            {reactions.length > 0 && (
                              <div className="mt-1.5 flex flex-wrap items-center gap-1">
                                {reactions.map((r) => {
                                  const reacted = r.userIds.includes(currentUserId);
                                  return (
                                    <button
                                      key={r.emoji}
                                      type="button"
                                      disabled={Boolean(channel.archivedAt)}
                                      onClick={() =>
                                        reactionMutation.mutate({
                                          messageId: msg.id,
                                          emoji: r.emoji,
                                          hasReacted: reacted,
                                        })
                                      }
                                      className={`inline-flex cursor-pointer items-center gap-1 rounded-full px-2 py-0.5 text-[12px] transition ${
                                        reacted
                                          ? "bg-[var(--color-brand-soft)] font-medium text-[var(--color-brand-soft-fg)]"
                                          : "bg-[var(--color-action-secondary-bg)] text-[var(--color-text-secondary)] hover:bg-[var(--color-action-secondary-bg-hover)] hover:text-[var(--color-text-primary)]"
                                      }`}
                                    >
                                      <span>{r.emoji}</span>
                                      <span className="font-mono text-[11px]">{r.count}</span>
                                    </button>
                                  );
                                })}
                              </div>
                            )}

                            {(msg.replyCount ?? 0) > 0 && (
                              <div className="mt-1.5">
                                <button
                                  type="button"
                                  onClick={() => onOpenThread(msg.id)}
                                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-[7px] bg-[var(--color-action-secondary-bg)] px-2.5 py-1 text-[12px] font-medium text-[var(--color-action-primary)] transition hover:bg-[var(--color-action-secondary-bg-hover)]"
                                >
                                  <MessageSquareText size={13} />
                                  <span>{msg.replyCount} trả lời</span>
                                  {msg.lastReplyAt && (
                                    <span className="text-[11px] font-normal text-[var(--color-text-muted)]">
                                      · gần nhất {formatTime(msg.lastReplyAt)}
                                    </span>
                                  )}
                                </button>
                              </div>
                            )}
                          </>
                        )}
                      </div>

                      {!isDeleted && !isEditing && (
                        <div className="absolute -top-3 right-2 hidden items-center gap-0.5 rounded-[8px] border border-[var(--color-border-default)] bg-[var(--color-bg-surface)] p-0.5 group-hover:flex">
                          {!channel.archivedAt && (
                            <>
                              {(["👍", "❤️"] as const).map((quickEmoji) => {
                                const existing = reactions.find((r) => r.emoji === quickEmoji);
                                return (
                                  <button
                                    key={quickEmoji}
                                    type="button"
                                    title={`Thả ${quickEmoji}`}
                                    onClick={() =>
                                      reactionMutation.mutate({
                                        messageId: msg.id,
                                        emoji: quickEmoji,
                                        hasReacted: Boolean(
                                          existing?.userIds.includes(currentUserId),
                                        ),
                                      })
                                    }
                                    className="cw-btn cw-btn-ghost !h-7 !w-7 !p-0 text-[13px]"
                                  >
                                    {quickEmoji}
                                  </button>
                                );
                              })}

                              <div className="relative">
                                <button
                                  type="button"
                                  title="Thêm biểu cảm"
                                  onMouseDown={(e) => e.stopPropagation()}
                                  onClick={(e) => {
                                    const listBottom =
                                      listRef.current?.getBoundingClientRect().bottom ?? 800;
                                    const btnBottom = e.currentTarget.getBoundingClientRect().bottom;
                                    setReactionPickerPlacement(
                                      listBottom - btnBottom < 260 ? "top" : "bottom",
                                    );
                                    setReactionPickerMsgId((cur) =>
                                      cur === msg.id ? null : msg.id,
                                    );
                                  }}
                                  className="cw-btn cw-btn-ghost !h-7 !w-7 !p-0"
                                >
                                  <SmilePlus size={13} />
                                </button>
                                {reactionPickerMsgId === msg.id && (
                                  <EmojiPickerPopover
                                    align="right"
                                    placement={reactionPickerPlacement}
                                    onSelect={(emoji) => {
                                      const existing = reactions.find((r) => r.emoji === emoji);
                                      reactionMutation.mutate({
                                        messageId: msg.id,
                                        emoji,
                                        hasReacted: Boolean(
                                          existing?.userIds.includes(currentUserId),
                                        ),
                                      });
                                    }}
                                    onClose={() => setReactionPickerMsgId(null)}
                                  />
                                )}
                              </div>
                            </>
                          )}

                          <button
                            type="button"
                            title="Trả lời trong thread"
                            onClick={() => onOpenThread(msg.parentId ?? msg.id)}
                            className="cw-btn cw-btn-ghost !h-7 !w-7 !p-0"
                          >
                            <MessageSquareText size={13} />
                          </button>

                          {!channel.archivedAt && (
                            <button
                              type="button"
                              title={msg.pinned ? "Bỏ ghim tin nhắn" : "Ghim tin nhắn"}
                              onClick={() =>
                                pinMutation.mutate({ messageId: msg.id, pinned: msg.pinned })
                              }
                              className={`cw-btn cw-btn-ghost !h-7 !w-7 !p-0 ${
                                msg.pinned ? "!text-[var(--color-action-primary)]" : ""
                              }`}
                            >
                              {msg.pinned ? <PinOff size={13} /> : <Pin size={13} />}
                            </button>
                          )}

                          <button
                            type="button"
                            title={msg.bookmarked ? "Bỏ lưu bookmark" : "Lưu bookmark"}
                            onClick={() =>
                              bookmarkMutation.mutate({
                                messageId: msg.id,
                                bookmarked: msg.bookmarked,
                              })
                            }
                            className={`cw-btn cw-btn-ghost !h-7 !w-7 !p-0 ${
                              msg.bookmarked ? "!text-[var(--color-action-primary)]" : ""
                            }`}
                          >
                            <Bookmark size={13} fill={msg.bookmarked ? "currentColor" : "none"} />
                          </button>

                          <button
                            type="button"
                            title="Đánh dấu chưa đọc từ đây"
                            onClick={() => markUnreadMutation.mutate(msg.seq)}
                            className="cw-btn cw-btn-ghost !h-7 !w-7 !p-0"
                          >
                            <Mail size={13} />
                          </button>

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
                              onClick={() => startEditing(msg)}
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
                    <MessageMarkdown body={opt.body} />
                  </div>
                </article>
              ))}
            </div>
          )}

          <div ref={bottomRef} />
        </div>
      </div>

      {!isNearBottom && messages.length > 0 && (
        <div className="pointer-events-none absolute right-0 bottom-28 left-0 z-20 flex justify-center">
          <button
            type="button"
            onClick={handleJumpToBottom}
            className="cw-btn cw-btn-secondary cw-btn--sm pointer-events-auto !rounded-full shadow-sm"
          >
            <ArrowDown size={14} />
            <span>Nhảy về tin mới nhất</span>
          </button>
        </div>
      )}

      <div className="shrink-0 border-t border-[var(--color-border-default)] bg-[var(--color-bg-surface)] px-4 py-3 sm:px-6">
        <div className="relative mx-auto max-w-4xl">
          {autocomplete && autocompleteOptions.length > 0 && (
            <div className="cw-card absolute right-0 bottom-full left-0 z-30 mb-2 max-w-sm overflow-hidden p-1">
              <div className="px-2.5 py-1 text-[10.5px] font-semibold uppercase tracking-wider text-[var(--color-text-muted)]">
                {autocomplete.kind === "@" ? "Nhắc thành viên" : "Chèn liên kết kênh"}
              </div>
              <ul>
                {autocompleteOptions.map((opt, idx) => {
                  const selected = idx === Math.min(autocompleteIdx, autocompleteOptions.length - 1);
                  return (
                    <li key={opt.key}>
                      <button
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          applyAutocomplete(opt);
                        }}
                        className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-[6px] px-2.5 py-1.5 text-left text-[13px] transition ${
                          selected
                            ? "bg-[var(--color-brand-soft)] font-semibold text-[var(--color-brand-soft-fg)]"
                            : "text-[var(--color-text-primary)] hover:bg-[var(--color-neutral-100)]"
                        }`}
                      >
                        <span className="truncate">{opt.label}</span>
                        <span className="truncate font-mono text-[11px] opacity-70">
                          {opt.sublabel}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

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
                  handleDraftChange(e.target.value, e.target.selectionStart);
                  e.target.style.height = "auto";
                  e.target.style.height = `${Math.min(e.target.scrollHeight, 160)}px`;
                }}
                onKeyDown={handleComposerKeyDown}
                placeholder={
                  channel.kind === "DM"
                    ? `Nhắn tin cho ${channelLabel}... (hỗ trợ **Markdown**, @mention)`
                    : `Gửi tin nhắn vào #${channelLabel}... (↑ để sửa tin cuối)`
                }
                className="block w-full resize-none bg-transparent px-3.5 pt-3 pb-2 text-[14px] leading-relaxed text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] focus:outline-none"
              />

              <div className="flex items-center justify-between gap-2 border-t border-[var(--color-border-subtle)] px-2.5 py-1.5">
                <div className="relative flex items-center gap-1 text-[11px] text-[var(--color-text-muted)]">
                  <button
                    type="button"
                    onClick={() => setShowEmojiPicker((v) => !v)}
                    title="Chèn emoji"
                    className="cw-btn cw-btn-ghost !h-7 !w-7 !p-0"
                  >
                    <Smile size={15} />
                  </button>

                  {showEmojiPicker && (
                    <EmojiPickerPopover
                      onSelect={insertEmoji}
                      onClose={() => setShowEmojiPicker(false)}
                    />
                  )}

                  <button
                    type="button"
                    onClick={handleSyncLatest}
                    title="Tải tin nhắn mới nhất"
                    className="cw-btn cw-btn-ghost !h-7 !px-2 !text-[12px]"
                  >
                    <RefreshCw size={13} />
                    <span className="hidden sm:inline">Đồng bộ mới</span>
                  </button>

                  {channel.slowmodeSeconds > 0 && (
                    <span
                      title={
                        canModerate
                          ? "Chế độ chậm (quản trị viên được miễn)"
                          : `Chế độ chậm: 1 tin / ${formatSlowmode(channel.slowmodeSeconds)}`
                      }
                      className="inline-flex items-center gap-1 rounded-[6px] bg-[var(--color-neutral-100)] px-2 py-0.5 text-[11px] font-medium text-[var(--color-text-secondary)]"
                    >
                      <Timer size={12} />
                      <span>
                        {slowmodeRemainingSec > 0
                          ? `Chờ ${slowmodeRemainingSec}s`
                          : formatSlowmode(channel.slowmodeSeconds)}
                      </span>
                    </span>
                  )}

                  <span className="hidden lg:inline">
                    Enter gửi · Shift+Enter xuống dòng · ↑ sửa tin cuối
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
                    disabled={!draft.trim() || slowmodeRemainingSec > 0}
                    onClick={handleSend}
                    className="cw-btn cw-btn-primary cw-btn--sm !h-8"
                  >
                    <SendHorizontal size={14} />
                    <span>{slowmodeRemainingSec > 0 ? `${slowmodeRemainingSec}s` : "Gửi"}</span>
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
