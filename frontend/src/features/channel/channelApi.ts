import { apiFetch } from "../../shared/api/httpClient";

export type ChannelKind = "PUBLIC" | "PRIVATE" | "DM";
export type NotificationLevel = "ALL" | "MENTIONS_ONLY" | "NONE";
export type PresenceStatus = "ONLINE" | "IDLE" | "DND" | "INVISIBLE" | "OFFLINE";

export interface DmPeer {
  userId: string;
  displayName: string;
  email: string;
}

export interface ChannelSummary {
  id: string;
  workspaceId: string;
  kind: ChannelKind;
  name: string | null;
  category: string | null;
  topic: string | null;
  slowmodeSeconds: number;
  lastSeq: number;
  lastReadSeq: number;
  unreadCount: number;
  notificationLevel: NotificationLevel;
  joined: boolean;
  archivedAt: string | null;
  dmPeer: DmPeer | null;
}

export function fetchChannels(workspaceId: string): Promise<ChannelSummary[]> {
  return apiFetch<ChannelSummary[]>(`/api/workspaces/${workspaceId}/channels`);
}

export function createChannel(
  workspaceId: string,
  payload: { name: string; kind: "PUBLIC" | "PRIVATE"; category?: string; topic?: string },
): Promise<ChannelSummary> {
  return apiFetch<ChannelSummary>(`/api/workspaces/${workspaceId}/channels`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateChannelSettings(
  channelId: string,
  payload: { category?: string; topic?: string; slowmodeSeconds?: number },
): Promise<ChannelSummary> {
  return apiFetch<ChannelSummary>(`/api/channels/${channelId}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function updateChannelNotifications(
  channelId: string,
  level: NotificationLevel,
): Promise<ChannelSummary> {
  return apiFetch<ChannelSummary>(`/api/channels/${channelId}/notifications`, {
    method: "PATCH",
    body: JSON.stringify({ level }),
  });
}

export function openDm(workspaceId: string, targetUserId: string): Promise<ChannelSummary> {
  return apiFetch<ChannelSummary>(`/api/workspaces/${workspaceId}/dm`, {
    method: "POST",
    body: JSON.stringify({ targetUserId }),
  });
}

export function joinChannel(channelId: string): Promise<ChannelSummary> {
  return apiFetch<ChannelSummary>(`/api/channels/${channelId}/join`, { method: "POST" });
}

export function inviteToChannel(channelId: string, userId: string): Promise<void> {
  return apiFetch<void>(`/api/channels/${channelId}/members`, {
    method: "POST",
    body: JSON.stringify({ userId }),
  });
}

export function leaveChannel(channelId: string): Promise<void> {
  return apiFetch<void>(`/api/channels/${channelId}/members/me`, { method: "DELETE" });
}

export function archiveChannel(channelId: string): Promise<void> {
  return apiFetch<void>(`/api/channels/${channelId}/archive`, { method: "POST" });
}

export interface ReadStateResponse {
  channelId: string;
  lastReadSeq: number;
  channelLastSeq: number;
  unreadCount: number;
}

export function markChannelRead(channelId: string, seq: number): Promise<ReadStateResponse> {
  return apiFetch<ReadStateResponse>(`/api/channels/${channelId}/read`, {
    method: "POST",
    body: JSON.stringify({ seq }),
  });
}

export function markChannelUnread(channelId: string, fromSeq: number): Promise<ReadStateResponse> {
  return apiFetch<ReadStateResponse>(`/api/channels/${channelId}/unread`, {
    method: "POST",
    body: JSON.stringify({ fromSeq }),
  });
}

export interface UserPresence {
  userId: string;
  status: PresenceStatus;
  customEmoji: string | null;
  customText: string | null;
  customExpiresAt: string | null;
}

export interface PresenceResponse {
  onlineUserIds: string[];
  presences: UserPresence[];
}

export function fetchWorkspacePresence(workspaceId: string): Promise<PresenceResponse> {
  return apiFetch<PresenceResponse>(`/api/workspaces/${workspaceId}/presence`);
}

export function fetchMyPresence(): Promise<UserPresence> {
  return apiFetch<UserPresence>("/api/presence/me");
}

export function updateMyPresence(payload: {
  status: PresenceStatus;
  customEmoji?: string;
  customText?: string;
  expiresInMinutes?: number;
}): Promise<UserPresence> {
  return apiFetch<UserPresence>("/api/presence/status", {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}
