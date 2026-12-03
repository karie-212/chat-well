import { apiFetch } from "../../shared/api/httpClient";
import type { ChannelKind } from "../channel/channelApi";

export interface ReactionSummary {
  emoji: string;
  count: number;
  userIds: string[];
}

export interface ChatMessage {
  id: string;
  channelId: string;
  seq: number;
  senderId: string;
  senderDisplayName: string;
  body: string;
  parentId: string | null;
  clientMsgId: string;
  editedAt: string | null;
  deletedAt: string | null;
  createdAt: string;
  replyCount: number;
  lastReplyAt: string | null;
  reactions: ReactionSummary[];
  mentionedUserIds: string[];
  pinned: boolean;
  bookmarked: boolean;
}

export interface MessagePage {
  items: ChatMessage[];
  hasMore: boolean;
  nextBeforeSeq: number | null;
  nextAfterSeq: number | null;
}

export interface ThreadResponse {
  parent: ChatMessage;
  replies: ChatMessage[];
}

export interface PinItem {
  id: string;
  channelId: string;
  messageId: string;
  pinnedBy: string;
  pinnedByDisplayName: string;
  createdAt: string;
  message: ChatMessage;
}

export interface BookmarkItem {
  messageId: string;
  channelId: string;
  workspaceId: string;
  channelKind: ChannelKind;
  channelName: string;
  createdAt: string;
  message: ChatMessage;
}

export interface MentionItem {
  messageId: string;
  channelId: string;
  workspaceId: string;
  channelKind: ChannelKind;
  channelName: string;
  message: ChatMessage;
}

export function fetchMessages(
  channelId: string,
  params: { beforeSeq?: number; afterSeq?: number; limit?: number } = {},
): Promise<MessagePage> {
  const search = new URLSearchParams();
  if (params.beforeSeq !== undefined) search.set("beforeSeq", String(params.beforeSeq));
  if (params.afterSeq !== undefined) search.set("afterSeq", String(params.afterSeq));
  if (params.limit !== undefined) search.set("limit", String(params.limit));
  const query = search.toString();
  return apiFetch<MessagePage>(`/api/channels/${channelId}/messages${query ? `?${query}` : ""}`);
}

export function sendMessage(
  channelId: string,
  payload: {
    clientMsgId: string;
    body: string;
    parentId?: string | null;
    mentionedUserIds?: string[];
  },
): Promise<ChatMessage> {
  return apiFetch<ChatMessage>(`/api/channels/${channelId}/messages`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function editMessage(messageId: string, body: string): Promise<ChatMessage> {
  return apiFetch<ChatMessage>(`/api/messages/${messageId}`, {
    method: "PATCH",
    body: JSON.stringify({ body }),
  });
}

export function deleteMessage(messageId: string): Promise<ChatMessage> {
  return apiFetch<ChatMessage>(`/api/messages/${messageId}`, {
    method: "DELETE",
  });
}

export function fetchThread(messageId: string): Promise<ThreadResponse> {
  return apiFetch<ThreadResponse>(`/api/messages/${messageId}/replies`);
}

export function addReaction(messageId: string, emoji: string): Promise<ChatMessage> {
  return apiFetch<ChatMessage>(
    `/api/messages/${messageId}/reactions/${encodeURIComponent(emoji)}`,
    { method: "PUT" },
  );
}

export function removeReaction(messageId: string, emoji: string): Promise<ChatMessage> {
  return apiFetch<ChatMessage>(
    `/api/messages/${messageId}/reactions/${encodeURIComponent(emoji)}`,
    { method: "DELETE" },
  );
}

export function pinMessage(channelId: string, messageId: string): Promise<PinItem> {
  return apiFetch<PinItem>(`/api/channels/${channelId}/pins/${messageId}`, {
    method: "POST",
  });
}

export function unpinMessage(channelId: string, messageId: string): Promise<void> {
  return apiFetch<void>(`/api/channels/${channelId}/pins/${messageId}`, {
    method: "DELETE",
  });
}

export function fetchChannelPins(channelId: string): Promise<PinItem[]> {
  return apiFetch<PinItem[]>(`/api/channels/${channelId}/pins`);
}

export function addBookmark(messageId: string): Promise<ChatMessage> {
  return apiFetch<ChatMessage>(`/api/bookmarks/${messageId}`, {
    method: "PUT",
  });
}

export function removeBookmark(messageId: string): Promise<void> {
  return apiFetch<void>(`/api/bookmarks/${messageId}`, {
    method: "DELETE",
  });
}

export function fetchBookmarks(workspaceId?: string): Promise<BookmarkItem[]> {
  const query = workspaceId ? `?workspaceId=${encodeURIComponent(workspaceId)}` : "";
  return apiFetch<BookmarkItem[]>(`/api/bookmarks${query}`);
}

export function fetchMentions(workspaceId?: string): Promise<MentionItem[]> {
  const query = workspaceId ? `?workspaceId=${encodeURIComponent(workspaceId)}` : "";
  return apiFetch<MentionItem[]>(`/api/mentions${query}`);
}

export interface LinkPreview {
  url: string;
  title: string | null;
  description: string | null;
  imageUrl: string | null;
  siteName: string | null;
}

export async function fetchLinkPreview(url: string): Promise<LinkPreview | null> {
  const res = await apiFetch<LinkPreview | undefined>(
    `/api/link-preview?url=${encodeURIComponent(url)}`,
  );
  return res ?? null;
}
