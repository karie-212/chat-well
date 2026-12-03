import { describe, expect, it } from "vitest";
import { ApiError } from "../../shared/api/httpClient";
import {
  extractCreateWorkspaceError,
  extractInviteToken,
  formatExpiryStatus,
  getInitials,
  slugify,
  validateCreateWorkspace,
} from "./workspaceUtils";

describe("workspaceUtils", () => {
  it("slugifies Vietnamese names including đ/Đ and trims hyphens", () => {
    expect(slugify("Đội Kỹ Thuật Backend!")).toBe("doi-ky-thuat-backend");
    expect(slugify("  Chat-Well   2026  ")).toBe("chat-well-2026");
  });

  it("extracts invite token from raw token or full invite URL", () => {
    expect(extractInviteToken("  abc_123-XYZ  ")).toEqual({
      token: "abc_123-XYZ",
      fromUrl: false,
    });
    expect(extractInviteToken("http://localhost:5174/invite/tok_99?ref=chat")).toEqual({
      token: "tok_99",
      fromUrl: true,
    });
    expect(extractInviteToken("/invite/my%20token")).toEqual({
      token: "my token",
      fromUrl: true,
    });
  });

  it("validates workspace name and slug rules", () => {
    expect(validateCreateWorkspace("", "")?.field).toBe("name");
    expect(validateCreateWorkspace("A", "a")?.field).toBe("slug");
    expect(validateCreateWorkspace("Team", "bad_slug")?.field).toBe("slug");
    expect(validateCreateWorkspace("Team", "-leading")?.field).toBe("slug");
    expect(validateCreateWorkspace("Engineering", "engineering")).toBeNull();
    expect(validateCreateWorkspace("Đội Sản Phẩm", "")).toBeNull();
  });

  it("maps WORKSPACE_SLUG_TAKEN API error to slug field", () => {
    const err = new ApiError(409, "Slug workspace đã tồn tại", "WORKSPACE_SLUG_TAKEN");
    expect(extractCreateWorkspaceError(err)).toEqual({
      field: "slug",
      message: "Slug workspace đã tồn tại",
    });
  });

  it("formats expiry countdown accurately", () => {
    const now = Date.parse("2026-12-04T10:00:00Z");
    expect(formatExpiryStatus("2026-12-04T09:59:00Z", now)).toEqual({
      label: "Đã hết hạn",
      expired: true,
    });
    expect(formatExpiryStatus("2026-12-04T10:45:00Z", now)).toEqual({
      label: "Còn 45 phút",
      expired: false,
    });
    expect(formatExpiryStatus("2026-12-04T15:00:00Z", now)).toEqual({
      label: "Còn 5 giờ",
      expired: false,
    });
    expect(formatExpiryStatus("2026-12-06T10:00:00Z", now)).toEqual({
      label: "Còn 2 ngày",
      expired: false,
    });
  });

  it("computes initials safely for empty and multi-word names", () => {
    expect(getInitials("")).toBe("WS");
    expect(getInitials("Engineering")).toBe("EN");
    expect(getInitials("Karie Tran")).toBe("KT");
  });
});
