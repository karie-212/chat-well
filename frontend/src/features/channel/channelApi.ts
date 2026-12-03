import { apiFetch } from "../../shared/api/httpClient";

export type ChannelKind = "PUBLIC" | "PRIVATE" | "DM";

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
  lastSeq: number;
  unreadCount: number;
  joined: boolean;
  archivedAt: string | null;
  dmPeer: DmPeer | null;
}

export function fetchChannels(workspaceId: string): Promise<ChannelSummary[]> {
  return apiFetch<ChannelSummary[]>(`/api/workspaces/${workspaceId}/channels`);
}

export function createChannel(
  workspaceId: string,
  payload: { name: string; kind: "PUBLIC" | "PRIVATE" },
): Promise<ChannelSummary> {
  return apiFetch<ChannelSummary>(`/api/workspaces/${workspaceId}/channels`, {
    method: "POST",
    body: JSON.stringify(payload),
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
