import { ApiError, getApiErrorMessage } from "../../shared/api/httpClient";

export type CreateWorkspaceField = "name" | "slug";

export interface WorkspaceFieldError {
  field: CreateWorkspaceField;
  message: string;
}

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .replace(/đ/g, "d")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 50);
}

export function getInitials(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return "WS";
  const parts = trimmed.split(/\s+/);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }
  return trimmed.slice(0, 2).toUpperCase();
}

export function extractInviteToken(rawInput: string): {
  token: string;
  fromUrl: boolean;
} {
  const trimmed = rawInput.trim();
  if (!trimmed) return { token: "", fromUrl: false };

  const invitePathMatch = trimmed.match(/\/invite\/([^/?#\s]+)/i);
  if (invitePathMatch?.[1]) {
    try {
      return { token: decodeURIComponent(invitePathMatch[1]), fromUrl: true };
    } catch {
      return { token: invitePathMatch[1], fromUrl: true };
    }
  }

  return { token: trimmed, fromUrl: false };
}

export function validateCreateWorkspace(
  nameInput: string,
  slugInput: string,
): WorkspaceFieldError | null {
  const name = nameInput.trim();
  const slug = slugInput.trim() || slugify(name);

  if (!name) {
    return { field: "name", message: "Tên workspace không được trống" };
  }
  if (name.length > 80) {
    return { field: "name", message: "Tên workspace tối đa 80 ký tự" };
  }
  if (!slug) {
    return { field: "slug", message: "Slug không được trống" };
  }
  if (slug.length < 2 || slug.length > 50) {
    return { field: "slug", message: "Slug phải từ 2 đến 50 ký tự" };
  }
  if (!SLUG_PATTERN.test(slug)) {
    return {
      field: "slug",
      message: "Slug chỉ gồm chữ thường, số và dấu gạch ngang ở giữa",
    };
  }
  return null;
}

export function extractCreateWorkspaceError(err: unknown): {
  field: CreateWorkspaceField | null;
  message: string;
} {
  if (err instanceof ApiError) {
    if (err.errors?.name) {
      return { field: "name", message: err.errors.name };
    }
    if (err.errors?.slug) {
      return { field: "slug", message: err.errors.slug };
    }
    if (err.code === "WORKSPACE_SLUG_TAKEN") {
      return { field: "slug", message: err.message };
    }
  }
  return { field: null, message: getApiErrorMessage(err, "Tạo workspace thất bại") };
}

export function formatShortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(date);
}

export function formatExpiryStatus(
  iso: string,
  nowMs: number = Date.now(),
): { label: string; expired: boolean } {
  const targetMs = new Date(iso).getTime();
  if (Number.isNaN(targetMs)) {
    return { label: "", expired: false };
  }
  const diffMs = targetMs - nowMs;
  if (diffMs <= 0) {
    return { label: "Đã hết hạn", expired: true };
  }
  const diffMinutes = Math.floor(diffMs / 60_000);
  if (diffMinutes < 60) {
    return { label: `Còn ${Math.max(1, diffMinutes)} phút`, expired: false };
  }
  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) {
    return { label: `Còn ${diffHours} giờ`, expired: false };
  }
  const diffDays = Math.ceil(diffHours / 24);
  return { label: `Còn ${diffDays} ngày`, expired: false };
}

export function getRoleLabel(role: "OWNER" | "ADMIN" | "MEMBER"): string {
  switch (role) {
    case "OWNER":
      return "Chủ sở hữu";
    case "ADMIN":
      return "Quản trị viên";
    default:
      return "Thành viên";
  }
}
