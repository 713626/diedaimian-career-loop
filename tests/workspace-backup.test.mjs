import assert from "node:assert/strict";
import test from "node:test";

import {
  WORKSPACE_BACKUP_LIMITS,
  WorkspaceBackupError,
  mergeWorkspaceBackup,
  parseWorkspaceBackup,
} from "../app/lib/workspace-backup.ts";

function backup(overrides = {}) {
  return {
    schemaVersion: 4,
    applications: [],
    resume: { name: "张同学", experiences: [] },
    profile: { graduationYear: "2027" },
    resumeVersions: [],
    interviews: [],
    interviewDraft: {},
    savedAt: "2026-08-15T08:00:00.000Z",
    ...overrides,
  };
}

test("解析有效的 schemaVersion 4 备份且不执行迁移", () => {
  const input = backup({ customField: { retained: true } });
  const parsed = parseWorkspaceBackup(JSON.stringify(input));

  assert.equal(parsed.schemaVersion, 4);
  assert.deepEqual(parsed.customField, { retained: true });
  assert.equal(parsed.resume.name, "张同学");
});

test("损坏的 JSON 返回可识别的错误", () => {
  assert.throws(
    () => parseWorkspaceBackup('{"schemaVersion":4,'),
    (error) => error instanceof WorkspaceBackupError
      && error.code === "INVALID_JSON"
      && error.message.includes("损坏"),
  );
});

test("拒绝错误根结构、缺失字段和不支持的版本", () => {
  assert.throws(() => parseWorkspaceBackup([]), { code: "INVALID_ROOT" });
  assert.throws(() => parseWorkspaceBackup({ schemaVersion: 4 }), { code: "MISSING_FIELD" });
  assert.throws(() => parseWorkspaceBackup(backup({ schemaVersion: 3 })), { code: "UNSUPPORTED_SCHEMA" });
  assert.throws(() => parseWorkspaceBackup(backup({ applications: {} })), { code: "INVALID_FIELD" });
});

test("拒绝超大文件、超长字符串和超大数组", () => {
  assert.throws(
    () => parseWorkspaceBackup("x".repeat(WORKSPACE_BACKUP_LIMITS.maxBytes + 1)),
    { code: "FILE_TOO_LARGE" },
  );
  assert.throws(
    () => parseWorkspaceBackup(backup({ resume: { summary: "x".repeat(WORKSPACE_BACKUP_LIMITS.maxStringLength + 1) } })),
    { code: "LIMIT_EXCEEDED" },
  );
  assert.throws(
    () => parseWorkspaceBackup(backup({ applications: Array.from({ length: WORKSPACE_BACKUP_LIMITS.maxArrayItems + 1 }, () => null) })),
    { code: "LIMIT_EXCEEDED" },
  );
});

test("合并按 id 去重、保留两侧数据且不修改输入", () => {
  const current = parseWorkspaceBackup(backup({
    schemaVersion: 5,
    applications: [
      { id: "app-1", company: "甲公司", status: "已投递", notes: "当前备注", history: [{ id: "h1", status: "已投递" }] },
      { id: "app-2", company: "乙公司" },
    ],
    resume: { name: "当前姓名", summary: "现有摘要", experiences: [{ id: "exp-1", detail: "原经历" }] },
    savedAt: "2026-08-15T09:00:00.000Z",
  }));
  const imported = parseWorkspaceBackup(backup({
    applications: [
      { id: "app-1", company: "甲公司", status: "面试", notes: "", history: [{ id: "h1", status: "已投递" }, { id: "h2", status: "面试" }] },
      { id: "app-3", company: "丙公司" },
    ],
    resume: { name: "", summary: "备份摘要", experiences: [{ id: "exp-2", detail: "备份经历" }] },
    savedAt: "2026-08-15T10:00:00.000Z",
  }));
  const before = JSON.stringify(current);

  const merged = mergeWorkspaceBackup(current, imported);

  assert.equal(merged.schemaVersion, 5);
  assert.equal(merged.savedAt, "2026-08-15T10:00:00.000Z");
  assert.equal(merged.applications.length, 3);
  assert.equal(merged.applications.find((item) => item.id === "app-1").status, "面试");
  assert.equal(merged.applications.find((item) => item.id === "app-1").notes, "当前备注");
  assert.equal(merged.applications.find((item) => item.id === "app-1").history.length, 2);
  assert.equal(merged.resume.name, "当前姓名");
  assert.equal(merged.resume.summary, "备份摘要");
  assert.equal(merged.resume.experiences.length, 2);
  assert.equal(JSON.stringify(current), before);
});
