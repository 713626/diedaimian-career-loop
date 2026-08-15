import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("declares the student job-search product shell", async () => {
  const [layout,page] = await Promise.all([
    readFile(new URL("../app/layout.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
  ]);
  assert.match(layout, /title: "迭代面｜学生求职与秋招实习工作台"/);
  assert.match(page, /正在打开你的求职工作台/);
  assert.doesNotMatch(`${layout}\n${page}`, /Your site is taking shape|codex-preview|Starter Project/);
});

test("keeps the core loop data-backed instead of demo-only", async () => {
  const [page, jobsRoute, packageJson] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/api/jobs/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../package.json", import.meta.url), "utf8"),
  ]);
  assert.match(page, /const initialApplications: Application\[\] = \[\]/);
  assert.match(page, /type StudentProfile/);
  assert.match(page, /type ResumeVersion/);
  assert.match(page, /interviewActions\(draft\)/);
  assert.match(page, /resumeVersions/);
  assert.doesNotMatch(page, /某能源数字科技公司|某工业软件企业|4 \/ 6 项行动/);
  assert.match(jobsRoute, /百度招聘官网/);
  assert.match(jobsRoute, /腾讯招聘官网/);
  assert.match(jobsRoute, /api\.mokahr\.com/);
  assert.match(jobsRoute, /buildSnapshot/);
  assert.match(jobsRoute, /SNAPSHOT_TTL_MS = 90 \* 1000/);
  assert.match(jobsRoute, /cache: "no-store"/);
  assert.match(jobsRoute, /pageSize/);
  assert.match(jobsRoute, /portals: portalEntries/);
  assert.match(jobsRoute, /listDetailData/);
  assert.match(jobsRoute, /domesticOnly: true/);
  assert.doesNotMatch(jobsRoute, /Greenhouse|Ashby|boards-api\.greenhouse|api\.ashbyhq/);
  assert.match(page, /仅保存在本机/);
  assert.doesNotMatch(page, /\/api\/workspace|SYNC_PREFERENCE_KEY|免费注册/);
  assert.match(page, /normalizeExternalUrl/);
  assert.match(page, /JOB_AUTO_REFRESH_MS = 2 \* 60 \* 1000/);
  assert.match(page, /visibilitychange/);
  assert.doesNotMatch(packageJson, /WRANGLER_LOG_PATH=/);
});

test("starts with a blank resume and renders two print-ready templates", async () => {
  const [page, styles] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
  ]);
  assert.match(page, /const initialResume: ResumeData = \{\s*name: "",\s*title: ""/s);
  assert.match(page, /清空当前简历/);
  assert.match(page, /清新单栏/);
  assert.match(page, /专业双栏/);
  assert.match(page, /空白字段不会进入成稿/);
  assert.match(styles, /resume-paper\.modern/);
  assert.match(styles, /@media print/);
});

test("ships a truthful PM case study and a recoverable local workspace", async () => {
  const [page, caseStudy, backup] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/case-study/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/lib/workspace-backup.ts", import.meta.url), "utf8"),
  ]);
  assert.match(caseStudy, /尚未完成真实用户验证/);
  assert.match(caseStudy, /北极星候选指标/);
  assert.match(page, /与当前数据合并/);
  assert.match(backup, /WORKSPACE_BACKUP_LIMITS/);
});
