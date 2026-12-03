import { apiFetch } from "../../shared/api/httpClient";

export type WorkspaceRole = "OWNER" | "ADMIN" | "MEMBER";

export interface WorkspaceSummary {
  id: string;
  slug: string;
  name: string;
  role: WorkspaceRole;
  createdAt: string;
}

export interface MemberSummary {
  userId: string;
  email: string;
  displayName: string;
  role: WorkspaceRole;
  joinedAt: string;
}

export interface InviteSummary {
  id: string;
  role: WorkspaceRole;
  maxUses: number;
  usedCount: number;
  expiresAt: string;
  createdAt: string;
}

export interface CreatedInviteResponse {
  id: string;
  token: string;
  role: WorkspaceRole;
  maxUses: number;
  expiresAt: string;
}

export function fetchWorkspaces(): Promise<WorkspaceSummary[]> {
  return apiFetch<WorkspaceSummary[]>("/api/workspaces");
}

export function createWorkspace(payload: {
  name: string;
  slug: string;
}): Promise<WorkspaceSummary> {
  return apiFetch<WorkspaceSummary>("/api/workspaces", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function fetchMembers(workspaceId: string): Promise<MemberSummary[]> {
  return apiFetch<MemberSummary[]>(`/api/workspaces/${workspaceId}/members`);
}

export function updateMemberRole(
  workspaceId: string,
  userId: string,
  role: "ADMIN" | "MEMBER",
): Promise<MemberSummary> {
  return apiFetch<MemberSummary>(`/api/workspaces/${workspaceId}/members/${userId}`, {
    method: "PATCH",
    body: JSON.stringify({ role }),
  });
}

export function deleteWorkspace(workspaceId: string): Promise<void> {
  return apiFetch<void>(`/api/workspaces/${workspaceId}`, { method: "DELETE" });
}

export function createInvite(
  workspaceId: string,
  payload: { role: "ADMIN" | "MEMBER"; maxUses: number; expiresInHours: number },
): Promise<CreatedInviteResponse> {
  return apiFetch<CreatedInviteResponse>(`/api/workspaces/${workspaceId}/invites`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function fetchInvites(workspaceId: string): Promise<InviteSummary[]> {
  return apiFetch<InviteSummary[]>(`/api/workspaces/${workspaceId}/invites`);
}

export function revokeInvite(workspaceId: string, inviteId: string): Promise<void> {
  return apiFetch<void>(`/api/workspaces/${workspaceId}/invites/${inviteId}`, {
    method: "DELETE",
  });
}

export function acceptInvite(token: string): Promise<WorkspaceSummary> {
  return apiFetch<WorkspaceSummary>(`/api/invites/${encodeURIComponent(token)}/accept`, {
    method: "POST",
  });
}
