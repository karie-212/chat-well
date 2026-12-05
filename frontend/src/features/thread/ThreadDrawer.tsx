import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Archive,
  Bookmark,
  Loader2,
  MessageSquareText,
  SendHorizontal,
  Smile,
  SmilePlus,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { getApiErrorMessage } from "../../shared/api/httpClient";
import { useToast } from "../../shared/ui/Toast";
import { subscribeChannelEvents } from "../../shared/ws/stompClient";
import type { ChannelSummary } from "../channel/channelApi";
import { EmojiPickerPopover } from "../chat/EmojiPickerPopover";
import {
  addBookmark,
  addReaction,
  deleteMessage,
  fetchThread,
  removeBookmark,
  removeReaction,
  sendMessage,
  type ChatMessage,
  type MessagePage,
  type ThreadResponse,
} from "../chat/messageApi";
import { MessageMarkdown } from "../chat/MessageMarkdown";
import { getInitials } from "../workspace/workspaceUtils";

interface ThreadDrawerProps {
  channel: ChannelSummary;
  rootMessageId: string;
  currentUserId: string;
  canModerate: boolean;
  onClose: () => void;
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
}

function mergeBroadcastIntoMessage(existing: ChatMessage, incoming: ChatMessage): ChatMessage {
  return {
    ...incoming,
    bookmarked: existing.bookmarked,
  };
}

export function ThreadDrawer({
  channel,
  rootMessageId,
  currentUserId,
  canModerate,
  onClose,
}: ThreadDrawerProps) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [replyDraft, setReplyDraft] = useState("");
  const [showComposerEmoji, setShowComposerEmoji] = useState(false);
  const [reactionPickerMsgId, setReactionPickerMsgId] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const threadQuery = useQuery({
    queryKey: ["thread", rootMessageId],
    queryFn: () => fetchThread(rootMessageId),
  });

  const resolvedRootId = threadQuery.data?.parent.id ?? rootMessageId;

  useEffect(() => {
    return subscribeChannelEvents(channel.id, (event) => {
      queryClient.setQueryData<ThreadResponse>(["thread", rootMessageId], (prev) => {
        if (!prev) return prev;
        const parentId = prev.parent.id;
        const msg = event.message;

        if (msg.id === parentId) {
          return { ...prev, parent: mergeBroadcastIntoMessage(prev.parent, msg) };
        }

        if (msg.parentId === parentId) {
          const existsIdx = prev.replies.findIndex((r) => r.id === msg.id);
          let nextReplies: ChatMessage[];
          if (existsIdx >= 0) {
            nextReplies = prev.replies.map((r, i) =>
              i === existsIdx ? mergeBroadcastIntoMessage(r, msg) : r,
            );
          } else if (event.kind === "CREATED") {
            nextReplies = [...prev.replies, msg].sort((a, b) => a.seq - b.seq);
          } else {
            return prev;
          }
          const activeCount = nextReplies.filter((r) => !r.deletedAt).length;
          const lastActive = [...nextReplies].reverse().find((r) => !r.deletedAt);
          return {
            parent: {
              ...prev.parent,
              replyCount: activeCount,
              lastReplyAt: lastActive?.createdAt ?? null,
            },
            replies: nextReplies,
          };
        }

        return prev;
      });
    });
  }, [channel.id, rootMessageId, queryClient]);

  const replyCount = threadQuery.data?.replies.length ?? 0;
  useEffect(() => {
    if (replyCount > 0) {
      bottomRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [replyCount]);

  function syncMessageInCaches(updated: ChatMessage) {
    queryClient.setQueryData<ThreadResponse>(["thread", rootMessageId], (prev) => {
      if (!prev) return prev;
      if (prev.parent.id === updated.id) {
        return { ...prev, parent: updated };
      }
      return {
        ...prev,
        replies: prev.replies.map((r) => (r.id === updated.id ? updated : r)),
      };
    });
    queryClient.setQueryData<MessagePage>(["messages", channel.id], (prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        items: prev.items.map((m) => (m.id === updated.id ? updated : m)),
      };
    });
  }

  const sendReplyMutation = useMutation({
    mutationFn: (body: string) =>
      sendMessage(channel.id, {
        clientMsgId: crypto.randomUUID(),
        body,
        parentId: resolvedRootId,
      }),
    onSuccess: (created) => {
      setReplyDraft("");
      setShowComposerEmoji(false);
      if (textareaRef.current) {
        textareaRef.current.style.height = "auto";
      }
      queryClient.setQueryData<ThreadResponse>(["thread", rootMessageId], (prev) => {
        if (!prev) return prev;
        if (prev.replies.some((r) => r.id === created.id)) return prev;
        const nextReplies = [...prev.replies, created].sort((a, b) => a.seq - b.seq);
        return {
          parent: {
            ...prev.parent,
            replyCount: nextReplies.filter((r) => !r.deletedAt).length,
            lastReplyAt: created.createdAt,
          },
          replies: nextReplies,
        };
      });
      queryClient.invalidateQueries({ queryKey: ["messages", channel.id] });
    },
    onError: (err) => {
      toast.error(getApiErrorMessage(err, "Gửi trả lời thất bại"));
    },
  });

  const reactionMutation = useMutation({
    mutationFn: ({ messageId, emoji, hasReacted }: { messageId: string; emoji: string; hasReacted: boolean }) =>
      hasReacted ? removeReaction(messageId, emoji) : addReaction(messageId, emoji),
    onSuccess: (updated) => {
      setReactionPickerMsgId(null);
      syncMessageInCaches(updated);
    },
    onError: (err) => toast.error(getApiErrorMessage(err, "Cập nhật biểu cảm thất bại")),
  });

  const bookmarkMutation = useMutation({
    mutationFn: ({ messageId, bookmarked }: { messageId: string; bookmarked: boolean }) =>
      bookmarked ? removeBookmark(messageId).then(() => null) : addBookmark(messageId),
    onSuccess: (updated, vars) => {
      if (updated) {
        syncMessageInCaches(updated);
      } else {
        queryClient.setQueryData<ThreadResponse>(["thread", rootMessageId], (prev) => {
          if (!prev) return prev;
          return {
            parent: prev.parent.id === vars.messageId ? { ...prev.parent, bookmarked: false } : prev.parent,
            replies: prev.replies.map((r) =>
              r.id === vars.messageId ? { ...r, bookmarked: false } : r,
            ),
          };
        });
        queryClient.setQueryData<MessagePage>(["messages", channel.id], (prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            items: prev.items.map((m) =>
              m.id === vars.messageId ? { ...m, bookmarked: false } : m,
            ),
          };
        });
      }
      queryClient.invalidateQueries({ queryKey: ["bookmarks"] });
    },
    onError: (err) => toast.error(getApiErrorMessage(err, "Cập nhật bookmark thất bại")),
  });

  const deleteMutation = useMutation({
    mutationFn: deleteMessage,
    onSuccess: (deleted) => {
      queryClient.setQueryData<ThreadResponse>(["thread", rootMessageId], (prev) => {
        if (!prev) return prev;
        if (prev.parent.id === deleted.id) {
          return { ...prev, parent: deleted };
        }
        const nextReplies = prev.replies.map((r) => (r.id === deleted.id ? deleted : r));
        const activeCount = nextReplies.filter((r) => !r.deletedAt).length;
        const lastActive = [...nextReplies].reverse().find((r) => !r.deletedAt);
        return {
          parent: {
            ...prev.parent,
            replyCount: activeCount,
            lastReplyAt: lastActive?.createdAt ?? null,
          },
          replies: nextReplies,
        };
      });
      queryClient.setQueryData<MessagePage>(["messages", channel.id], (prev) => {
        if (!prev) return prev;
        const prevEntry = prev.items.find((m) => m.id === deleted.id);
        const shouldDecrementParent =
          Boolean(deleted.parentId) && Boolean(prevEntry) && !prevEntry?.deletedAt;
        return {
          ...prev,
          items: prev.items.map((m) => {
            if (m.id === deleted.id) return deleted;
            if (shouldDecrementParent && m.id === deleted.parentId) {
              return { ...m, replyCount: Math.max(0, (m.replyCount ?? 0) - 1) };
            }
            return m;
          }),
        };
      });
      queryClient.invalidateQueries({ queryKey: ["pins", channel.id] });
      queryClient.invalidateQueries({ queryKey: ["bookmarks"] });
      queryClient.invalidateQueries({ queryKey: ["mentions"] });
    },
    onError: (err) => toast.error(getApiErrorMessage(err, "Xóa tin nhắn thất bại")),
  });

  function handleSendReply() {
    const trimmed = replyDraft.trim();
    if (!trimmed || channel.archivedAt || sendReplyMutation.isPending) return;
    sendReplyMutation.mutate(trimmed);
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSendReply();
    }
  }

  function renderMessageItem(msg: ChatMessage, isParent: boolean) {
    const isDeleted = Boolean(msg.deletedAt);
    const isOwn = msg.senderId === currentUserId;
    const reactions = msg.reactions ?? [];

    return (
      <article
        key={msg.id}
        className={`group relative rounded-[8px] px-2.5 py-2 transition ${
          isParent ? "bg-[var(--color-neutral-50)]" : "hover:bg-[var(--color-neutral-100)]"
        }`}
      >
        <div className="flex gap-2.5">
          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[7px] border border-[var(--color-border-default)] bg-[var(--color-avatar-bg)] text-[11px] font-bold text-[var(--color-avatar-fg)]">
            {getInitials(msg.senderDisplayName)}
          </div>
          <div className="min-w-0 flex-1">
            <div className="mb-0.5 flex items-baseline gap-2">
              <span className="truncate text-[13.5px] font-semibold text-[var(--color-text-primary)]">
                {msg.senderDisplayName}
              </span>
              <span className="text-[11px] text-[var(--color-text-muted)]">
                {formatTime(msg.createdAt)}
              </span>
              <span className="font-mono text-[10px] text-[var(--color-text-muted)] opacity-60">
                #{msg.seq}
              </span>
            </div>

            {isDeleted ? (
              <p className="flex items-center gap-1.5 text-[13px] italic text-[var(--color-text-muted)]">
                <Trash2 size={12} />
                <span>Tin nhắn đã bị xóa</span>
              </p>
            ) : (
              <>
                <MessageMarkdown body={msg.body} edited={Boolean(msg.editedAt)} />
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
              </>
            )}
          </div>
        </div>

        {!isDeleted && (
          <div className="absolute -top-2 right-2 hidden items-center gap-0.5 rounded-[7px] border border-[var(--color-border-default)] bg-[var(--color-bg-surface)] p-0.5 group-hover:flex">
            {!channel.archivedAt && (
              <div className="relative">
                <button
                  type="button"
                  title="Thả biểu cảm"
                  onClick={() =>
                    setReactionPickerMsgId((cur) => (cur === msg.id ? null : msg.id))
                  }
                  className="cw-btn cw-btn-ghost !h-6 !w-6 !p-0"
                >
                  <SmilePlus size={13} />
                </button>
                {reactionPickerMsgId === msg.id && (
                  <EmojiPickerPopover
                    align="right"
                    placement="bottom"
                    onSelect={(emoji) => {
                      const existing = reactions.find((r) => r.emoji === emoji);
                      reactionMutation.mutate({
                        messageId: msg.id,
                        emoji,
                        hasReacted: Boolean(existing?.userIds.includes(currentUserId)),
                      });
                    }}
                    onClose={() => setReactionPickerMsgId(null)}
                  />
                )}
              </div>
            )}

            <button
              type="button"
              title={msg.bookmarked ? "Bỏ lưu bookmark" : "Lưu bookmark"}
              onClick={() =>
                bookmarkMutation.mutate({ messageId: msg.id, bookmarked: msg.bookmarked })
              }
              className={`cw-btn cw-btn-ghost !h-6 !w-6 !p-0 ${
                msg.bookmarked ? "!text-[var(--color-action-primary)]" : ""
              }`}
            >
              <Bookmark size={13} fill={msg.bookmarked ? "currentColor" : "none"} />
            </button>

            {(isOwn || canModerate) && !isParent && (
              <button
                type="button"
                title="Xóa trả lời"
                onClick={() => deleteMutation.mutate(msg.id)}
                className="cw-btn cw-btn-ghost !h-6 !w-6 !p-0 hover:!text-[var(--color-danger)]"
              >
                <Trash2 size={13} />
              </button>
            )}
          </div>
        )}
      </article>
    );
  }

  const parent = threadQuery.data?.parent;
  const replies = threadQuery.data?.replies ?? [];
  const activeReplyCount = replies.filter((r) => !r.deletedAt).length;

  return (
    <aside className="flex h-full w-full flex-col border-l border-[var(--color-border-default)] bg-[var(--color-bg-surface)] lg:w-[390px] xl:w-[420px]">
      <div className="flex h-[50px] shrink-0 items-center justify-between border-b border-[var(--color-border-default)] px-4">
        <div className="flex min-w-0 items-center gap-2">
          <MessageSquareText size={16} className="shrink-0 text-[var(--color-text-muted)]" />
          <h2 className="truncate text-[14.5px] font-semibold text-[var(--color-text-primary)]">
            Thread
          </h2>
          <span className="truncate text-[12px] text-[var(--color-text-muted)]">
            {channel.kind === "DM" ? channel.dmPeer?.displayName ?? "DM" : `#${channel.name}`}
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Đóng thread"
          className="cw-btn cw-btn-ghost !h-7 !w-7 !p-0"
        >
          <X size={16} />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
        {threadQuery.isLoading ? (
          <div className="flex items-center justify-center gap-2 py-12 text-[13px] text-[var(--color-text-muted)]">
            <Loader2 size={15} className="animate-spin" />
            <span>Đang tải thread...</span>
          </div>
        ) : threadQuery.isError || !parent ? (
          <div className="rounded-[8px] border border-[var(--color-border-default)] p-4 text-center text-[13px] text-[var(--color-text-muted)]">
            Không thể tải nội dung thread.
          </div>
        ) : (
          <div className="space-y-3">
            {renderMessageItem(parent, true)}

            <div className="flex items-center gap-2.5 px-1">
              <span className="text-[11.5px] font-semibold text-[var(--color-text-muted)]">
                {activeReplyCount > 0 ? `${activeReplyCount} trả lời` : "Chưa có trả lời"}
              </span>
              <div className="h-px flex-1 bg-[var(--color-border-default)]" />
            </div>

            <div className="space-y-1">
              {replies.map((reply) => renderMessageItem(reply, false))}
            </div>
            <div ref={bottomRef} />
          </div>
        )}
      </div>

      <div className="shrink-0 border-t border-[var(--color-border-default)] bg-[var(--color-bg-surface)] p-3">
        {channel.archivedAt || parent?.deletedAt ? (
          <div className="flex items-center justify-center gap-2 rounded-[8px] border border-[var(--color-border-default)] bg-[var(--color-neutral-50)] px-3 py-2.5 text-[12.5px] text-[var(--color-text-muted)]">
            <Archive size={14} />
            <span>
              {parent?.deletedAt
                ? "Tin nhắn gốc đã bị xóa — không thể trả lời thêm."
                : "Kênh đã lưu trữ — không thể trả lời."}
            </span>
          </div>
        ) : (
          <div className="relative rounded-[9px] border border-[var(--color-border-input)] bg-[var(--color-bg-page)] transition-colors focus-within:border-[var(--color-border-focus)] hover:border-[var(--color-border-focus)]">
            <textarea
              ref={textareaRef}
              rows={1}
              maxLength={4000}
              value={replyDraft}
              onChange={(e) => {
                setReplyDraft(e.target.value);
                e.target.style.height = "auto";
                e.target.style.height = `${Math.min(e.target.scrollHeight, 130)}px`;
              }}
              onKeyDown={handleKeyDown}
              placeholder="Trả lời trong thread..."
              className="block w-full resize-none bg-transparent px-3 pt-2.5 pb-1.5 text-[13.5px] leading-relaxed text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] focus:outline-none"
            />
            <div className="flex items-center justify-between border-t border-[var(--color-border-subtle)] px-2 py-1">
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setShowComposerEmoji((v) => !v)}
                  title="Chèn emoji"
                  className="cw-btn cw-btn-ghost !h-7 !w-7 !p-0"
                >
                  <Smile size={14} />
                </button>
                {showComposerEmoji && (
                  <EmojiPickerPopover
                    onSelect={(emoji) => {
                      setReplyDraft((prev) => prev + emoji);
                      setShowComposerEmoji(false);
                      textareaRef.current?.focus();
                    }}
                    onClose={() => setShowComposerEmoji(false)}
                  />
                )}
              </div>
              <button
                type="button"
                disabled={!replyDraft.trim() || sendReplyMutation.isPending}
                onClick={handleSendReply}
                className="cw-btn cw-btn-primary cw-btn--sm !h-7 !px-2.5 !text-[12px]"
              >
                {sendReplyMutation.isPending ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : (
                  <SendHorizontal size={13} />
                )}
                <span>Trả lời</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
