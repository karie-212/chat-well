import { ApiError, getApiErrorMessage } from "../../shared/api/httpClient";

export type LoginField = "email" | "password";
export type RegisterField = "displayName" | "email" | "password";

export interface FieldValidationError<F extends string> {
  field: F;
  message: string;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateLogin(
  email: string,
  password: string,
): FieldValidationError<LoginField> | null {
  const trimmedEmail = email.trim();
  if (!trimmedEmail) {
    return { field: "email", message: "Email không được trống" };
  }
  if (!EMAIL_PATTERN.test(trimmedEmail)) {
    return { field: "email", message: "Email không hợp lệ" };
  }
  if (!password.trim()) {
    return { field: "password", message: "Mật khẩu không được trống" };
  }
  return null;
}

export function validateRegister(
  displayName: string,
  email: string,
  password: string,
): FieldValidationError<RegisterField> | null {
  const trimmedName = displayName.trim();
  if (!trimmedName) {
    return { field: "displayName", message: "Tên hiển thị không được trống" };
  }
  if (trimmedName.length > 50) {
    return { field: "displayName", message: "Tên hiển thị tối đa 50 ký tự" };
  }

  const trimmedEmail = email.trim();
  if (!trimmedEmail) {
    return { field: "email", message: "Email không được trống" };
  }
  if (!EMAIL_PATTERN.test(trimmedEmail)) {
    return { field: "email", message: "Email không hợp lệ" };
  }

  if (!password.trim()) {
    return { field: "password", message: "Mật khẩu không được trống" };
  }
  if (password.length < 8 || password.length > 72) {
    return { field: "password", message: "Mật khẩu phải từ 8 đến 72 ký tự" };
  }
  return null;
}

function extractFieldError<F extends string>(
  err: unknown,
  fields: readonly F[],
  fallback: string,
): { field: F | null; message: string } {
  if (err instanceof ApiError && err.errors) {
    for (const field of fields) {
      const msg = err.errors[field];
      if (msg) return { field, message: msg };
    }
  }
  return { field: null, message: getApiErrorMessage(err, fallback) };
}

export function extractLoginError(err: unknown) {
  return extractFieldError<LoginField>(err, ["email", "password"], "Đăng nhập thất bại");
}

export function extractRegisterError(err: unknown) {
  const result = extractFieldError<RegisterField>(
    err,
    ["displayName", "email", "password"],
    "Đăng ký thất bại",
  );
  if (!result.field && err instanceof ApiError && err.code === "EMAIL_ALREADY_EXISTS") {
    return { field: "email" as const, message: result.message };
  }
  return result;
}
