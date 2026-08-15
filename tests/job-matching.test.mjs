import assert from "node:assert/strict";
import test from "node:test";

import {
  applicationIdentity,
  assessEligibility,
  normalizeExternalUrl,
  scoreForProfile,
} from "../app/lib/job-matching.ts";
import {
  extractGraduationYears,
  inferMinimumDegree,
  isDomesticLocation,
  parseExperienceYears,
} from "../app/lib/job-source-utils.ts";
import { decodeSnapshot, encodeSnapshot } from "../app/lib/snapshot-codec.ts";

const profile = {
  stage: "秋招",
  graduationYear: "2027",
  highestDegree: "硕士",
  experienceYears: "0",
  internshipMonths: "3",
  targetRoles: "产品经理, AI 产品经理",
  targetCities: "北京, 上海",
  strengths: "AI, 数据分析",
};

const campusJob = {
  id: "campus-1",
  company: "国内科技公司",
  title: "2027届 AI 产品经理",
  city: "北京",
  type: "校招",
  tags: ["产品", "AI"],
  recruitmentType: "campus",
  graduationYears: ["2027"],
  minDegree: "bachelor",
  minExperienceYears: 0,
  minInternshipMonths: null,
};

test("秋招只把符合毕业年份和学历的校招职位判为符合", () => {
  const result = assessEligibility(campusJob, profile);
  assert.equal(result.status, "eligible");
  assert.ok(result.reasons.some((reason) => reason.includes("2027届")));
});

test("毕业年份、招聘类型和实习时长会阻断不合格职位", () => {
  assert.equal(assessEligibility({ ...campusJob, graduationYears:["2026"] }, profile).status, "ineligible");
  assert.equal(assessEligibility({ ...campusJob, recruitmentType:"social", graduationYears:[] }, profile).status, "ineligible");
  assert.equal(assessEligibility({ ...campusJob, recruitmentType:"internship", graduationYears:[], minInternshipMonths:6 }, { ...profile, stage:"实习" }).status, "ineligible");
});

test("缺失校招毕业年份时明确标记待核验", () => {
  const result = assessEligibility({ ...campusJob, graduationYears:[] }, profile);
  assert.equal(result.status, "unknown");
  assert.ok(result.unknowns.includes("未提取到明确毕业年份"));
});

test("画像缺失或数字非法时不会误判为资格不符", () => {
  assert.equal(assessEligibility(campusJob, { ...profile, graduationYear:"" }).status, "unknown");
  assert.equal(assessEligibility({ ...campusJob, minDegree:"doctor" }, { ...profile, targetCities:"" }).status, "unknown");
  const socialJob = { ...campusJob, recruitmentType:"social", graduationYears:[], minExperienceYears:2 };
  assert.equal(assessEligibility(socialJob, { ...profile, stage:"普通求职", experienceYears:"not-a-number" }).status, "unknown");
});

test("只根据标题推断的招聘类型不能排除职位", () => {
  const inferred = { ...campusJob, recruitmentType:undefined, title:"社会招聘 产品经理", type:"社招", graduationYears:[] };
  const result = assessEligibility(inferred, profile);
  assert.equal(result.status, "unknown");
  assert.ok(result.unknowns.some((reason) => reason.includes("标题推断")));
});

test("相关度用于排序但不会掩盖资格不符", () => {
  const result = scoreForProfile({ ...campusJob, graduationYears:["2026"] }, profile, "AI 数据分析");
  assert.equal(result.eligibility.status, "ineligible");
  assert.ok(result.score < 75);
});

test("投递身份优先使用职位 ID，手动记录包含城市", () => {
  assert.notEqual(
    applicationIdentity({ company:"同一公司", title:"产品经理", city:"北京" }),
    applicationIdentity({ company:"同一公司", title:"产品经理", city:"上海" }),
  );
  assert.equal(
    applicationIdentity({ id:"job-42", company:"旧公司名", title:"旧标题", city:"北京" }),
    applicationIdentity({ id:"job-42", company:"新公司名", title:"新标题", city:"上海" }),
  );
});

test("外部链接只允许 HTTP(S)", () => {
  assert.equal(normalizeExternalUrl("javascript:alert(1)"), "");
  assert.equal(normalizeExternalUrl("data:text/html,test"), "");
  assert.equal(normalizeExternalUrl("not-a-url"), "");
  assert.equal(normalizeExternalUrl("https://example.com/jobs"), "https://example.com/jobs");
});

test("职位文本工具提取毕业年份、最低学历、经验并排除海外地点", () => {
  assert.deepEqual(extractGraduationYears("面向2027届及28届毕业生"), ["2027", "2028"]);
  assert.equal(inferMinimumDegree("本科及以上，硕士优先"), "bachelor");
  assert.equal(parseExperienceYears("3年以上工作经验"), 3);
  assert.equal(isDomesticLocation("北京 / 上海"), true);
  assert.equal(isDomesticLocation("北京 / Singapore"), false);
});

test("职位快照使用 gzip 往返且兼容旧版明文 JSON", async () => {
  const value = { generatedAt:"2026-08-14T00:00:00.000Z", jobs:Array.from({ length:50 }, (_,index) => ({ id:index, title:"产品经理" })) };
  const encoded = await encodeSnapshot(value);
  assert.match(encoded, /^gzip:/);
  assert.deepEqual(await decodeSnapshot(encoded), value);
  assert.deepEqual(await decodeSnapshot(JSON.stringify(value)), value);
});
