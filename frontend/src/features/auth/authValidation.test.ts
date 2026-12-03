import { describe, expect, it } from "vitest";
import { ApiError } from "../../shared/api/httpClient";
import {
  extractLoginError,
  extractRegisterError,
  validateLogin,
  validateRegister,
} from "./authValidation";

describe("authValidation", () => {
  it("validates login email and password", () => {
    expect(validateLogin("", "")).toEqual({
      field: "email",
      message: "Email không được trống",
    });
    expect(validateLogin("abc@domain", "password123")).toEqual({
      field: "email",
      message: "Email không hợp lệ",
    });
    expect(validateLogin("user@example.com", "   ")).toEqual({
      field: "password",
      message: "Mật khẩu không được trống",
    });
    expect(validateLogin(" user@example.com ", "secret123")).toBeNull();
  });

  it("validates register displayName, email, and password length", () => {
    expect(validateRegister("  ", "user@example.com", "secret123")).toEqual({
      field: "displayName",
      message: "Tên hiển thị không được trống",
    });
    expect(validateRegister("a".repeat(51), "user@example.com", "secret123")).toEqual({
      field: "displayName",
      message: "Tên hiển thị tối đa 50 ký tự",
    });
    expect(validateRegister("An", "bad-email", "secret123")).toEqual({
      field: "email",
      message: "Email không hợp lệ",
    });
    expect(validateRegister("An", "an@example.com", "short")).toEqual({
      field: "password",
      message: "Mật khẩu phải từ 8 đến 72 ký tự",
    });
    expect(validateRegister("An", "an@example.com", "secret123")).toBeNull();
  });

  it("extracts field-level errors, conflict code, and fallback message", () => {
    const validationErr = new ApiError(400, "Dữ liệu đầu vào không hợp lệ", undefined, {
      email: "Email không hợp lệ",
    });
    expect(extractLoginError(validationErr)).toEqual({
      field: "email",
      message: "Email không hợp lệ",
    });

    const conflictErr = new ApiError(409, "Email đã được sử dụng", "EMAIL_ALREADY_EXISTS");
    expect(extractRegisterError(conflictErr)).toEqual({
      field: "email",
      message: "Email đã được sử dụng",
    });

    expect(extractLoginError(new Error("boom"))).toEqual({
      field: null,
      message: "Đăng nhập thất bại",
    });
  });
});
