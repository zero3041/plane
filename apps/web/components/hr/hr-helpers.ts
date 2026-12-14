/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

export interface IWorkspaceRoleMeta {
  label: string;
  shortLabel: string;
  badgeClass: string;
}

export interface IAccountStatusMeta {
  label: string;
  badgeClass: string;
}

export function stripVietnameseAccents(value: string | null | undefined): string {
  if (!value) return "";
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "d")
    .toLowerCase()
    .trim();
}

/** Derive the address local part. The server supplies the configured email domain. */
export function buildAutoCorporateEmailName(fullName: string | null | undefined, employeeCode?: string | null): string {
  const unaccented = stripVietnameseAccents(fullName);
  const rawParts = unaccented.split(/\s+/).filter(Boolean);
  const tokens: string[] = [];
  for (const part of rawParts) {
    const cleaned = part.replace(/[^a-z0-9]/g, "");
    if (cleaned) tokens.push(cleaned);
  }

  let prefix = "nv";
  if (tokens.length === 1) {
    prefix = tokens[0];
  } else if (tokens.length > 1) {
    const given = tokens[tokens.length - 1];
    let initials = "";
    for (let idx = 0; idx < tokens.length - 1; idx += 1) {
      initials += tokens[idx][0] ?? "";
    }
    prefix = `${given}${initials}`;
  }

  const codeClean = stripVietnameseAccents(employeeCode).replace(/[^a-z0-9]/g, "") || "vmxxxx";
  return `${prefix}.${codeClean}`;
}

/**
 * Auto-slugifies Vietnamese department names for Workspace URLs.
 * Example: "Phòng Pháp chế" -> "phap-che", "Ban Giám Đốc" -> "ban-giam-doc"
 */
export function slugifyDepartmentName(name: string | null | undefined): string {
  const unaccented = stripVietnameseAccents(name);
  if (!unaccented) return "";
  const withoutPhongPrefix = unaccented.replace(/^phong\s+/, "").trim();
  const base = withoutPhongPrefix || unaccented;
  return base
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

export function getEmployeeInitials(fullName: string | null | undefined): string {
  if (!fullName) return "NV";
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "NV";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  const first = parts[0][0] ?? "";
  const last = parts[parts.length - 1][0] ?? "";
  return `${first}${last}`.toUpperCase();
}

export function getWorkspaceRoleMeta(role: 20 | 15 | 5): IWorkspaceRoleMeta {
  if (role === 20) {
    return {
      label: "Quản trị phòng (Admin)",
      shortLabel: "Trưởng phòng / Admin",
      badgeClass: "border-accent-strong/35 bg-accent-subtle text-accent-primary",
    };
  }
  if (role === 15) {
    return {
      label: "Nhân viên (Member)",
      shortLabel: "Thành viên",
      badgeClass: "border-subtle bg-layer-1 text-secondary",
    };
  }
  return {
    label: "Khách (Guest)",
    shortLabel: "Khách",
    badgeClass: "border-subtle bg-layer-1 text-tertiary",
  };
}

export function getAccountStatusMeta(isActive: boolean): IAccountStatusMeta {
  if (isActive) {
    return {
      label: "Hoạt động",
      badgeClass: "border-success-primary/30 bg-success-subtle text-success-primary",
    };
  }
  return {
    label: "Đã khóa",
    badgeClass: "border-danger-primary/30 bg-danger-subtle text-danger-primary",
  };
}

export function sortWithComparator<T>(items: readonly T[], compare: (a: T, b: T) => number): T[] {
  const result: T[] = [];
  for (const item of items) {
    let insertIdx = result.length;
    while (insertIdx > 0 && compare(result[insertIdx - 1], item) > 0) {
      insertIdx -= 1;
    }
    result.splice(insertIdx, 0, item);
  }
  return result;
}

export function extractApiErrorMessage(err: unknown, fallback: string): string {
  if (!err || typeof err !== "object") return fallback;
  const maybeRecord = err as Record<string, unknown>;

  // Direct error payload or Axios error response.data
  let payload: unknown = maybeRecord;
  if (
    maybeRecord.response &&
    typeof maybeRecord.response === "object" &&
    (maybeRecord.response as Record<string, unknown>).data
  ) {
    payload = (maybeRecord.response as Record<string, unknown>).data;
  }

  if (typeof payload === "string" && payload.trim()) {
    return payload.trim();
  }

  if (payload && typeof payload === "object") {
    const dataObj = payload as Record<string, unknown>;
    if (typeof dataObj.detail === "string" && dataObj.detail.trim()) return dataObj.detail.trim();
    if (typeof dataObj.error === "string" && dataObj.error.trim()) return dataObj.error.trim();
    if (typeof dataObj.message === "string" && dataObj.message.trim()) return dataObj.message.trim();

    for (const val of Object.values(dataObj)) {
      if (Array.isArray(val) && typeof val[0] === "string" && val[0].trim()) {
        return val[0].trim();
      }
      if (typeof val === "string" && val.trim()) {
        return val.trim();
      }
    }
  }

  if (typeof maybeRecord.message === "string" && maybeRecord.message.trim()) {
    return maybeRecord.message.trim();
  }

  return fallback;
}
