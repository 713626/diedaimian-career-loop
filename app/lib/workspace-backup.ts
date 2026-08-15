export const WORKSPACE_BACKUP_LIMITS = {
  maxBytes: 5 * 1024 * 1024,
  maxArrayItems: 5_000,
  maxStringLength: 100_000,
  maxObjectKeys: 500,
  maxDepth: 16,
  maxNodes: 60_000,
} as const;

export type WorkspaceBackupSchemaVersion = 4 | 5;

export type WorkspaceBackup = Record<string, unknown> & {
  schemaVersion: WorkspaceBackupSchemaVersion;
  applications: unknown[];
  resume: Record<string, unknown>;
  profile: Record<string, unknown>;
  resumeVersions: unknown[];
  interviews: unknown[];
  interviewDraft: Record<string, unknown>;
  savedAt: string;
};

export type WorkspaceBackupErrorCode =
  | "INVALID_JSON"
  | "FILE_TOO_LARGE"
  | "INVALID_ROOT"
  | "UNSUPPORTED_SCHEMA"
  | "MISSING_FIELD"
  | "INVALID_FIELD"
  | "LIMIT_EXCEEDED";

export class WorkspaceBackupError extends Error {
  readonly code: WorkspaceBackupErrorCode;

  constructor(code: WorkspaceBackupErrorCode, message: string) {
    super(message);
    this.name = "WorkspaceBackupError";
    this.code = code;
  }
}

const arrayFields = ["applications", "resumeVersions", "interviews"] as const;
const objectFields = ["resume", "profile"] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function utf8ByteLength(value: string) {
  let bytes = 0;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff && index + 1 < value.length) {
      const next = value.charCodeAt(index + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        index += 1;
      } else bytes += 3;
    } else bytes += 3;
  }
  return bytes;
}

function requireOwnField(root: Record<string, unknown>, field: string) {
  if (!Object.prototype.hasOwnProperty.call(root, field)) {
    throw new WorkspaceBackupError("MISSING_FIELD", `备份缺少必需字段“${field}”。`);
  }
}

function validateLimits(value: unknown) {
  let nodes = 0;
  const ancestors = new Set<object>();

  const visit = (candidate: unknown, path: string, depth: number): void => {
    nodes += 1;
    if (nodes > WORKSPACE_BACKUP_LIMITS.maxNodes) {
      throw new WorkspaceBackupError("LIMIT_EXCEEDED", "备份包含的数据项过多，无法安全导入。");
    }
    if (depth > WORKSPACE_BACKUP_LIMITS.maxDepth) {
      throw new WorkspaceBackupError("LIMIT_EXCEEDED", `“${path}”嵌套层级过深。`);
    }
    if (typeof candidate === "string") {
      if (candidate.length > WORKSPACE_BACKUP_LIMITS.maxStringLength) {
        throw new WorkspaceBackupError("LIMIT_EXCEEDED", `“${path}”文本过长，无法安全导入。`);
      }
      return;
    }
    if (candidate === null || typeof candidate !== "object") return;
    if (ancestors.has(candidate)) {
      throw new WorkspaceBackupError("INVALID_JSON", `“${path}”包含循环引用，不是有效 JSON 数据。`);
    }

    ancestors.add(candidate);
    if (Array.isArray(candidate)) {
      if (candidate.length > WORKSPACE_BACKUP_LIMITS.maxArrayItems) {
        throw new WorkspaceBackupError(
          "LIMIT_EXCEEDED",
          `“${path}”包含 ${candidate.length} 项，超过单个列表 ${WORKSPACE_BACKUP_LIMITS.maxArrayItems} 项的安全上限。`,
        );
      }
      candidate.forEach((item, index) => visit(item, `${path}[${index}]`, depth + 1));
    } else {
      const entries = Object.entries(candidate);
      if (entries.length > WORKSPACE_BACKUP_LIMITS.maxObjectKeys) {
        throw new WorkspaceBackupError("LIMIT_EXCEEDED", `“${path}”包含的字段过多，无法安全导入。`);
      }
      for (const [key, item] of entries) {
        if (key.length > 200) {
          throw new WorkspaceBackupError("LIMIT_EXCEEDED", `“${path}”包含过长的字段名。`);
        }
        visit(item, `${path}.${key}`, depth + 1);
      }
    }
    ancestors.delete(candidate);
  };

  visit(value, "工作区", 0);
}

function parseJsonInput(input: unknown): unknown {
  if (typeof input === "string") {
    if (utf8ByteLength(input) > WORKSPACE_BACKUP_LIMITS.maxBytes) {
      throw new WorkspaceBackupError(
        "FILE_TOO_LARGE",
        `备份文件不能超过 ${WORKSPACE_BACKUP_LIMITS.maxBytes / 1024 / 1024} MB。`,
      );
    }
    try {
      return JSON.parse(input) as unknown;
    } catch {
      throw new WorkspaceBackupError("INVALID_JSON", "备份文件不是有效的 JSON，可能已损坏或选择了错误文件。");
    }
  }

  let serialized: string;
  try {
    serialized = JSON.stringify(input);
  } catch {
    throw new WorkspaceBackupError("INVALID_JSON", "备份数据无法转换为有效 JSON。");
  }
  if (typeof serialized !== "string") {
    throw new WorkspaceBackupError("INVALID_ROOT", "备份根节点必须是一个对象。");
  }
  if (utf8ByteLength(serialized) > WORKSPACE_BACKUP_LIMITS.maxBytes) {
    throw new WorkspaceBackupError(
      "FILE_TOO_LARGE",
      `备份文件不能超过 ${WORKSPACE_BACKUP_LIMITS.maxBytes / 1024 / 1024} MB。`,
    );
  }
  return JSON.parse(serialized) as unknown;
}

/**
 * Parses an exported workspace without migrating or mutating it. Schema v4 and
 * v5 are intentionally returned unchanged so the page-level normalizer remains
 * the single migration boundary.
 */
export function parseWorkspaceBackup(input: unknown): WorkspaceBackup {
  const value = parseJsonInput(input);
  if (!isRecord(value)) {
    throw new WorkspaceBackupError("INVALID_ROOT", "备份根节点必须是一个对象，不能是列表或空值。");
  }

  if (value.schemaVersion !== 4 && value.schemaVersion !== 5) {
    throw new WorkspaceBackupError("UNSUPPORTED_SCHEMA", "仅支持 CareerLoop schemaVersion 4 或 5 的工作区备份。");
  }
  for (const field of [...arrayFields, ...objectFields, "savedAt"]) requireOwnField(value, field);
  for (const field of arrayFields) {
    if (!Array.isArray(value[field])) {
      throw new WorkspaceBackupError("INVALID_FIELD", `备份字段“${field}”必须是列表。`);
    }
  }
  for (const field of objectFields) {
    if (!isRecord(value[field])) {
      throw new WorkspaceBackupError("INVALID_FIELD", `备份字段“${field}”必须是对象。`);
    }
  }
  if (typeof value.savedAt !== "string") {
    throw new WorkspaceBackupError("INVALID_FIELD", "备份字段“savedAt”必须是文本时间。");
  }
  if (value.interviewDraft !== undefined && !isRecord(value.interviewDraft)) {
    throw new WorkspaceBackupError("INVALID_FIELD", "备份字段“interviewDraft”必须是对象。");
  }
  if (value.interview !== undefined && !isRecord(value.interview)) {
    throw new WorkspaceBackupError("INVALID_FIELD", "旧版备份字段“interview”必须是对象。");
  }
  if (value.interviewDraft === undefined && value.interview === undefined) {
    throw new WorkspaceBackupError("MISSING_FIELD", "备份缺少面试草稿字段“interviewDraft”。");
  }

  validateLimits(value);
  return value as WorkspaceBackup;
}

function stableSerialize(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableSerialize).join(",")}]`;
  if (isRecord(value)) {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableSerialize(value[key])}`).join(",")}}`;
  }
  const serialized = JSON.stringify(value);
  return serialized === undefined ? "undefined" : serialized;
}

function arrayIdentity(value: unknown) {
  if (isRecord(value) && typeof value.id === "string" && value.id.trim()) return `id:${value.id}`;
  return `value:${stableSerialize(value)}`;
}

function mergeValues(current: unknown, imported: unknown): unknown {
  if (Array.isArray(current) && Array.isArray(imported)) {
    const merged: unknown[] = [];
    const positions = new Map<string, number>();
    for (const item of [...current, ...imported]) {
      const identity = arrayIdentity(item);
      const position = positions.get(identity);
      if (position === undefined) {
        positions.set(identity, merged.length);
        merged.push(item);
      } else {
        merged[position] = mergeValues(merged[position], item);
      }
    }
    return merged;
  }
  if (isRecord(current) && isRecord(imported)) {
    const merged: Record<string, unknown> = { ...current };
    for (const [key, value] of Object.entries(imported)) {
      merged[key] = key in merged ? mergeValues(merged[key], value) : value;
    }
    return merged;
  }
  if (imported === null || imported === undefined || imported === "") return current;
  return imported;
}

function latestSavedAt(current: string, imported: string) {
  const currentTime = Date.parse(current);
  const importedTime = Date.parse(imported);
  if (Number.isNaN(currentTime)) return imported;
  if (Number.isNaN(importedTime)) return current;
  return importedTime >= currentTime ? imported : current;
}

/**
 * Combines a validated backup with the current workspace. Records with the
 * same non-empty id are merged, exact id-less records are de-duplicated, and
 * non-empty imported scalar values win without erasing existing text with an
 * empty imported value. Neither argument is mutated.
 */
export function mergeWorkspaceBackup(current: WorkspaceBackup, imported: WorkspaceBackup): WorkspaceBackup {
  const safeCurrent = parseWorkspaceBackup(current);
  const safeImported = parseWorkspaceBackup(imported);
  const merged = mergeValues(safeCurrent, safeImported);
  if (!isRecord(merged)) {
    throw new WorkspaceBackupError("INVALID_ROOT", "合并后的工作区结构无效。");
  }
  merged.schemaVersion = safeCurrent.schemaVersion === 5 || safeImported.schemaVersion === 5 ? 5 : 4;
  merged.savedAt = latestSavedAt(safeCurrent.savedAt, safeImported.savedAt);
  return parseWorkspaceBackup(merged);
}
