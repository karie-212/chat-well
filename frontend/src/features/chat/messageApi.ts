import { apiFetch } from "../../shared/api/httpClient";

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
}

export interface MessagePage {
  items: ChatMessage[];
  hasMore: boolean;
  nextBeforeSeq: number | null;
  nextAfterSeq: number | null;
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
  payload: { clientMsgId: string; body: string; parentId?: string | null },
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
