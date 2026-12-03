import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AtSign,
  Bookmark,
  BookmarkX,
  Hash,
  Loader2,
  Lock,
  MessageSquareText,
  Pin,
  PinOff,
  X,
} from "lucide-react";
import { getApiErrorMessage } from "../../shared/api/httpClient";
import { useToast } from "../../shared/ui/Toast";
import type { ChannelKind, ChannelSummary } from "../channel/channelApi";
import {
  fetchBookmarks,
  fetchChannelPins,
  fetchMentions,
  removeBookmark,
  unpinMessage,
  type MessagePage,
} from "../chat/messageApi";
import { MessageMarkdown } from "../chat/MessageMarkdown";

function formatDateTime(iso: string): string {
  const date = new Date(iso);
  return date.toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function ChannelTag({ kind, name }: { kind: ChannelKind; name: string }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-[5px] bg-[var(--color-neutral-100)] px-1.5 py-0.5 text-[11px] font-medium text-[var(--color-text-secondary)]">
      {kind === "DM" ? (
        <AtSign size={11} />
      ) : kind === "PRIVATE" ? (
        <Lock size={11} />
      ) : (
        <Hash size={11} />
      )}
      <span className="max-w-[140px] truncate">{name}</span>
    </span>
  );
}

interface PinsDrawerProps {
  channel: ChannelSummary;
  onOpenThread: (messageId: string) => void;
  onClose: () => void;
}

export function PinsDrawer({ channel, onOpenThread, onClose }: PinsDrawerProps) {
  const queryClient = useQueryClient();
  const toast = useToast();

  const pinsQuery = useQuery({
    queryKey: ["pins", channel.id],
    queryFn: () => fetchChannelPins(channel.id),
  });

  const unpinMutation = useMutation({
    mutationFn: (messageId: string) => unpinMessage(channel.id, messageId),
    onSuccess: (_, messageId) => {
      queryClient.invalidateQueries({ queryKey: ["pins", channel.id] });
      queryClient.setQueryData<MessagePage>(["messages", channel.id], (prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          items: prev.items.map((m) => (m.id === messageId ? { ...m, pinned: false } : m)),
        };
      });
      toast.success("Đã bỏ ghim tin nhắn");
    },
    onError: (err) => toast.error(getApiErrorMessage(err, "Bỏ ghim thất bại")),
  });

  const pins = pinsQuery.data ?? [];

  return (
    <aside className="flex h-full w-full flex-col border-l border-[var(--color-border-default)] bg-[var(--color-bg-surface)] lg:w-[370px]">
      <div className="flex h-[50px] shrink-0 items-center justify-between border-b border-[var(--color-border-default)] px-4">
        <div className="flex items-center gap-2">
          <Pin size={15} className="text-[var(--color-text-muted)]" />
          <h2 className="text-[14.5px] font-semibold text-[var(--color-text-primary)]">
            Tin đã ghim ({pins.length})
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Đóng tin đã ghim"
          className="cw-btn cw-btn-ghost !h-7 !w-7 !p-0"
        >
          <X size={16} />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {pinsQuery.isLoading ? (
          <div className="flex items-center justify-center gap-2 py-10 text-[13px] text-[var(--color-text-muted)]">
            <Loader2 size={15} className="animate-spin" />
            <span>Đang tải tin đã ghim...</span>
          </div>
        ) : pins.length === 0 ? (
          <div className="rounded-[8px] border border-[var(--color-border-default)] px-4 py-8 text-center">
            <Pin size={20} className="mx-auto text-[var(--color-text-muted)] opacity-60" />
            <p className="mt-2 text-[13px] font-medium text-[var(--color-text-secondary)]">
              Chưa có tin nhắn nào được ghim
            </p>
            <p className="mt-1 text-[12px] text-[var(--color-text-muted)]">
              Di chuột vào tin nhắn quan trọng và bấm biểu tượng ghim để lưu tại đây.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {pins.map((item) => (
              <div
                key={item.id}
                className="rounded-[8px] border border-[var(--color-border-default)] bg-[var(--color-bg-page)] p-3"
              >
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-[13px] font-semibold text-[var(--color-text-primary)]">
                      {item.message.senderDisplayName}
                    </span>
                    <span className="ml-2 text-[11px] text-[var(--color-text-muted)]">
                      {formatDateTime(item.message.createdAt)}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-0.5">
                    <button
                      type="button"
                      title="Mở thread"
                      onClick={() => onOpenThread(item.message.parentId ?? item.messageId)}
                      className="cw-btn cw-btn-ghost !h-6 !w-6 !p-0"
                    >
                      <MessageSquareText size={13} />
                    </button>
                    {!channel.archivedAt && (
                      <button
                        type="button"
                        title="Bỏ ghim"
                        disabled={unpinMutation.isPending}
                        onClick={() => unpinMutation.mutate(item.messageId)}
                        className="cw-btn cw-btn-ghost !h-6 !w-6 !p-0 hover:!text-[var(--color-danger)]"
                      >
                        <PinOff size={13} />
                      </button>
                    )}
                  </div>
                </div>
                <MessageMarkdown body={item.message.body} edited={Boolean(item.message.editedAt)} />
                <div className="mt-2 text-[11px] text-[var(--color-text-muted)]">
                  Ghim bởi {item.pinnedByDisplayName} · {formatDateTime(item.createdAt)}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
}

interface SavedAndMentionsDrawerProps {
  mode: "bookmarks" | "mentions";
  workspaceId: string;
  onSelectChannel: (channelId: string) => void;
  onClose: () => void;
}

export function SavedAndMentionsDrawer({
  mode,
  workspaceId,
  onSelectChannel,
  onClose,
}: SavedAndMentionsDrawerProps) {
  const queryClient = useQueryClient();
  const toast = useToast();

  const bookmarksQuery = useQuery({
    queryKey: ["bookmarks", workspaceId],
    queryFn: () => fetchBookmarks(workspaceId),
    enabled: mode === "bookmarks",
  });

  const mentionsQuery = useQuery({
    queryKey: ["mentions", workspaceId],
    queryFn: () => fetchMentions(workspaceId),
    enabled: mode === "mentions",
  });

  const removeBookmarkMutation = useMutation({
    mutationFn: ({ messageId }: { messageId: string; channelId: string }) =>
      removeBookmark(messageId),
    onSuccess: (_, vars) => {
      queryClient.invalidateQueries({ queryKey: ["bookmarks", workspaceId] });
      queryClient.setQueryData<MessagePage>(["messages", vars.channelId], (prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          items: prev.items.map((m) =>
            m.id === vars.messageId ? { ...m, bookmarked: false } : m,
          ),
        };
      });
      toast.success("Đã bỏ lưu tin nhắn");
    },
    onError: (err) => toast.error(getApiErrorMessage(err, "Bỏ lưu thất bại")),
  });

  const isLoading = mode === "bookmarks" ? bookmarksQuery.isLoading : mentionsQuery.isLoading;
  const bookmarks = bookmarksQuery.data ?? [];
  const mentions = mentionsQuery.data ?? [];

  return (
    <aside className="flex h-full w-full flex-col border-l border-[var(--color-border-default)] bg-[var(--color-bg-surface)] lg:w-[370px]">
      <div className="flex h-[50px] shrink-0 items-center justify-between border-b border-[var(--color-border-default)] px-4">
        <div className="flex items-center gap-2">
          {mode === "bookmarks" ? (
            <Bookmark size={15} className="text-[var(--color-text-muted)]" />
          ) : (
            <AtSign size={15} className="text-[var(--color-text-muted)]" />
          )}
          <h2 className="text-[14.5px] font-semibold text-[var(--color-text-primary)]">
            {mode === "bookmarks"
              ? `Tin đã lưu (${bookmarks.length})`
              : `Nhắc đến bạn (${mentions.length})`}
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Đóng bảng"
          className="cw-btn cw-btn-ghost !h-7 !w-7 !p-0"
        >
          <X size={16} />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {isLoading ? (
          <div className="flex items-center justify-center gap-2 py-10 text-[13px] text-[var(--color-text-muted)]">
            <Loader2 size={15} className="animate-spin" />
            <span>Đang tải...</span>
          </div>
        ) : mode === "bookmarks" ? (
          bookmarks.length === 0 ? (
            <div className="rounded-[8px] border border-[var(--color-border-default)] px-4 py-8 text-center">
              <Bookmark size={20} className="mx-auto text-[var(--color-text-muted)] opacity-60" />
              <p className="mt-2 text-[13px] font-medium text-[var(--color-text-secondary)]">
                Chưa có tin nhắn đã lưu
              </p>
              <p className="mt-1 text-[12px] text-[var(--color-text-muted)]">
                Bookmark là danh sách riêng tư chỉ mình bạn thấy.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {bookmarks.map((item) => (
                <div
                  key={item.messageId}
                  className="rounded-[8px] border border-[var(--color-border-default)] bg-[var(--color-bg-page)] p-3"
                >
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onSelectChannel(item.channelId)}
                      className="cursor-pointer transition hover:opacity-80"
                    >
                      <ChannelTag kind={item.channelKind} name={item.channelName} />
                    </button>
                    <button
                      type="button"
                      title="Bỏ lưu"
                      disabled={removeBookmarkMutation.isPending}
                      onClick={() =>
                        removeBookmarkMutation.mutate({
                          messageId: item.messageId,
                          channelId: item.channelId,
                        })
                      }
                      className="cw-btn cw-btn-ghost !h-6 !w-6 !p-0 hover:!text-[var(--color-danger)]"
                    >
                      <BookmarkX size={13} />
                    </button>
                  </div>
                  <div className="mb-1 flex items-baseline gap-2">
                    <span className="text-[13px] font-semibold text-[var(--color-text-primary)]">
                      {item.message.senderDisplayName}
                    </span>
                    <span className="text-[11px] text-[var(--color-text-muted)]">
                      {formatDateTime(item.message.createdAt)}
                    </span>
                  </div>
                  <MessageMarkdown
                    body={item.message.body}
                    edited={Boolean(item.message.editedAt)}
                  />
                </div>
              ))}
            </div>
          )
        ) : mentions.length === 0 ? (
          <div className="rounded-[8px] border border-[var(--color-border-default)] px-4 py-8 text-center">
            <AtSign size={20} className="mx-auto text-[var(--color-text-muted)] opacity-60" />
            <p className="mt-2 text-[13px] font-medium text-[var(--color-text-secondary)]">
              Chưa có lượt nhắc đến nào
            </p>
            <p className="mt-1 text-[12px] text-[var(--color-text-muted)]">
              Khi ai đó gõ @tên của bạn trong kênh bạn tham gia, tin nhắn sẽ hiện ở đây.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {mentions.map((item) => (
              <div
                key={item.messageId}
                className="rounded-[8px] border border-[var(--color-border-default)] bg-[var(--color-bg-page)] p-3"
              >
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onSelectChannel(item.channelId)}
                    className="cursor-pointer transition hover:opacity-80"
                  >
                    <ChannelTag kind={item.channelKind} name={item.channelName} />
                  </button>
                  <span className="text-[11px] text-[var(--color-text-muted)]">
                    {formatDateTime(item.message.createdAt)}
                  </span>
                </div>
                <div className="mb-1 text-[13px] font-semibold text-[var(--color-text-primary)]">
                  {item.message.senderDisplayName}
                </div>
                <MessageMarkdown body={item.message.body} edited={Boolean(item.message.editedAt)} />
              </div>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
}
