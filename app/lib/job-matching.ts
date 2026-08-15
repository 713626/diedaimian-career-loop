import type { DegreeCode } from "./job-source-utils";

export type RecruitmentType = "campus" | "internship" | "social" | "portal";
export type EligibilityStatus = "eligible" | "unknown" | "ineligible";

export type MatchableJob = {
  id: string;
  company: string;
  title: string;
  city: string;
  type: string;
  tags: string[];
  recruitmentType?: RecruitmentType;
  graduationYears?: string[];
  minDegree?: DegreeCode;
  minExperienceYears?: number | null;
  minInternshipMonths?: number | null;
};

export type MatchProfile = {
  stage: "秋招" | "校招" | "实习" | "普通求职";
  graduationYear: string;
  highestDegree: "专科" | "本科" | "硕士" | "博士";
  experienceYears: string;
  internshipMonths: string;
  targetRoles: string;
  targetCities: string;
  strengths: string;
};

const degreeRank: Record<MatchProfile["highestDegree"], number> = { 专科: 1, 本科: 2, 硕士: 3, 博士: 4 };
const requiredDegreeRank: Record<DegreeCode, number> = { unknown: 0, associate: 1, bachelor: 2, master: 3, doctor: 4 };

export function inferRecruitmentType(job: MatchableJob): RecruitmentType {
  if (job.recruitmentType) return job.recruitmentType;
  if (/实习/.test(`${job.type} ${job.title}`)) return "internship";
  if (/校招|应届|毕业生/.test(`${job.type} ${job.title}`)) return "campus";
  return "social";
}

function validNonNegativeNumber(value: string) {
  if (!value.trim()) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

/**
 * Only structured, explicit requirements may exclude a job. Missing profile
 * fields and text-based inference always remain “待核验”, so incomplete input
 * can never silently hide a potentially suitable role.
 */
export function assessEligibility(job: MatchableJob, profile: MatchProfile) {
  const reasons: string[] = [];
  const unknowns: string[] = [];
  const failures: string[] = [];
  const profileComplete = /^20\d{2}$/.test(profile.graduationYear.trim()) && Boolean(profile.targetRoles.trim()) && Boolean(profile.targetCities.trim());
  const fail = (message: string) => {
    if (profileComplete) failures.push(message);
    else unknowns.push(`画像未完整，暂不排除：${message}`);
  };
  const recruitmentType = inferRecruitmentType(job);
  const expectedType = profile.stage === "实习" ? "internship" : profile.stage === "普通求职" ? "social" : "campus";

  if (recruitmentType === "portal") {
    unknowns.push("需要进入官网选择具体职位");
  } else if (!job.recruitmentType) {
    unknowns.push(`招聘类型由标题推断为${recruitmentType === "internship" ? "实习" : recruitmentType === "campus" ? "校招" : "社招"}，需在来源页核验`);
  } else if (recruitmentType !== expectedType) {
    fail(`招聘类型不符合${profile.stage}`);
  } else {
    reasons.push(`招聘类型符合${profile.stage}`);
  }

  if (job.graduationYears?.length) {
    const graduationYear = profile.graduationYear.trim();
    if (!/^20\d{2}$/.test(graduationYear)) unknowns.push("请先填写四位毕业年份");
    else if (job.graduationYears.includes(graduationYear)) reasons.push(`毕业年份符合${graduationYear}届`);
    else fail(`仅面向${job.graduationYears.join("/")}届`);
  } else if (recruitmentType === "campus") {
    unknowns.push("未提取到明确毕业年份");
  }

  const requiredDegree = requiredDegreeRank[job.minDegree ?? "unknown"];
  if (requiredDegree > 0) {
    if (degreeRank[profile.highestDegree] >= requiredDegree) reasons.push("学历满足最低要求");
    else fail("学历低于岗位最低要求");
  } else {
    unknowns.push("学历要求待核验");
  }

  const experienceYears = validNonNegativeNumber(profile.experienceYears);
  if (typeof job.minExperienceYears === "number" && job.minExperienceYears > 0) {
    if (experienceYears === null) unknowns.push("请填写有效的全职经验年限");
    else if (job.minExperienceYears > experienceYears) fail(`要求至少${job.minExperienceYears}年经验`);
    else reasons.push("全职经验满足最低要求");
  } else if (typeof job.minExperienceYears !== "number" && recruitmentType === "social") {
    unknowns.push("经验年限待核验");
  }

  if (recruitmentType === "internship" && typeof job.minInternshipMonths === "number" && job.minInternshipMonths > 0) {
    const internshipMonths = validNonNegativeNumber(profile.internshipMonths);
    if (internshipMonths === null) unknowns.push("请填写可连续实习月数");
    else if (internshipMonths < job.minInternshipMonths) fail(`要求至少实习${job.minInternshipMonths}个月`);
    else reasons.push("可实习时长满足最低要求");
  }

  reasons.push(...failures);
  const status: EligibilityStatus = failures.length ? "ineligible" : unknowns.length ? "unknown" : "eligible";
  return { status, reasons, unknowns };
}

export function splitTerms(value: string) {
  return value.split(/[,，、\s]+/).map((item) => item.trim().toLowerCase()).filter((item) => item.length > 1);
}

export function scoreForProfile(job: MatchableJob, profile: MatchProfile, resumeSkills = "") {
  const eligibility = assessEligibility(job, profile);
  const text = `${job.title} ${job.tags.join(" ")} ${job.city}`.toLowerCase();
  const roleTerms = splitTerms(profile.targetRoles);
  if (/产品/.test(profile.targetRoles)) roleTerms.push("product", "product manager", "产品");
  if (/数据/.test(profile.targetRoles)) roleTerms.push("data", "analytics", "数据");
  if (/运营/.test(profile.targetRoles)) roleTerms.push("operations", "运营");
  if (/项目/.test(profile.targetRoles)) roleTerms.push("project manager", "program manager", "项目");
  const roleHits = [...new Set(roleTerms)].filter((term) => text.includes(term)).slice(0, 3);
  const strengthHits = splitTerms(`${profile.strengths},${resumeSkills}`).filter((term) => text.includes(term)).slice(0, 3);
  const desiredCities = splitTerms(profile.targetCities);
  const cityHits = [...new Set(desiredCities)].filter((term) => text.includes(term)).slice(0, 2);
  const senior = /senior|staff|principal|director|head|vp|lead|manager ii|高级|资深|总监|负责人/i.test(job.title);
  let score = 38 + Math.min(30, roleHits.length * 12) + Math.min(12, strengthHits.length * 4) + (cityHits.length ? 10 : 0);
  if (eligibility.status === "eligible") score += 14;
  if (eligibility.status === "unknown") score += 3;
  if (eligibility.status === "ineligible") score -= 45;
  if (senior) score -= 24;
  return {
    score: Math.max(1, Math.min(95, score)),
    eligibility,
    evidence: [
      roleHits.length ? `方向命中：${roleHits.join("、")}` : "方向相关度待核验",
      strengthHits.length ? `能力词命中：${strengthHits.join("、")}` : "未发现明显能力词重合",
      cityHits.length ? `地点命中：${cityHits.join("、")}` : "地点未命中",
    ],
  };
}

export function applicationIdentity(job: { id?: string; company: string; title: string; city: string }) {
  return job.id ? `job:${job.id}` : `manual:${job.company.trim()}|${job.title.trim()}|${job.city.trim()}`.toLowerCase();
}

export function normalizeExternalUrl(value: string) {
  if (!value.trim()) return "";
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : "";
  } catch {
    return "";
  }
}
