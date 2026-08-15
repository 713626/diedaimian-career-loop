"use client";

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { applicationIdentity, normalizeExternalUrl, scoreForProfile, type EligibilityStatus, type RecruitmentType } from "./lib/job-matching";
import type { DegreeCode } from "./lib/job-source-utils";
import { mergeWorkspaceBackup, parseWorkspaceBackup, type WorkspaceBackup } from "./lib/workspace-backup";

type View = "dashboard" | "jobs" | "resume" | "applications" | "interview";
type ApplicationStatus = "已收藏" | "待投递" | "已投递" | "笔试" | "面试" | "Offer" | "不合适";

type Job = {
  id: string;
  company: string;
  title: string;
  city: string;
  type: string;
  tags: string[];
  source: string;
  sourceUrl: string;
  posted: string;
  deadline: string;
  verified: boolean;
  recruitmentType: RecruitmentType;
  graduationYears: string[];
  minDegree: DegreeCode;
  minExperienceYears: number | null;
  minInternshipMonths: number | null;
  qualificationSummary: string;
  availability: "open";
  lastCheckedAt: string;
};

type RankedJob = Job & { match: number; reason: string; eligibilityStatus: EligibilityStatus; eligibilityReasons: string[]; eligibilityUnknowns: string[] };
type JobPortal = Pick<Job, "id" | "company" | "title" | "city" | "type" | "tags" | "source" | "sourceUrl" | "posted" | "deadline"> & { disclaimer: string; availability: "unknown" };
type JobSourceStatus = { name: string; ok: boolean; count: number; error?: string; stale?: boolean; truncated?: boolean; attemptedAt?: string; lastSuccessfulAt?: string | null; dataAsOf?: string | null };
type JobMeta = { total: number; availableJobs: number; portalEntries: number; domesticOnly?: boolean; healthySources: number; totalSources: number; generatedAt: string; dataAsOf?: string; durationMs: number; page: number; pageSize: number; totalPages: number; hasMore: boolean; staleSources: string[]; truncatedSources: string[] };

type ApplicationHistoryEvent = { id: string; status: ApplicationStatus; at: string; note: string };
type ApplicationJobSnapshot = Pick<Job, "company" | "title" | "city" | "source" | "sourceUrl" | "posted" | "deadline" | "qualificationSummary" | "lastCheckedAt">;

type Application = {
  id: string;
  jobId: string;
  company: string;
  title: string;
  city: string;
  status: ApplicationStatus;
  sourceUrl: string;
  appliedAt: string;
  nextAt: string;
  resumeVersion: string;
  resumeVersionId: string;
  notes: string;
  history: ApplicationHistoryEvent[];
  jobSnapshot?: ApplicationJobSnapshot;
};

type Education = { school: string; degree: string; major: string; start: string; end: string; detail: string };
type Experience = { id: string; name: string; role: string; start: string; end: string; detail: string };
type ResumeData = {
  name: string;
  title: string;
  phone: string;
  email: string;
  city: string;
  summary: string;
  education: Education;
  experiences: Experience[];
  skills: string;
};

type StudentProfile = {
  stage: "秋招" | "校招" | "实习" | "普通求职";
  graduationYear: string;
  highestDegree: "专科" | "本科" | "硕士" | "博士";
  experienceYears: string;
  internshipMonths: string;
  targetRoles: string;
  targetCities: string;
  strengths: string;
};

type ResumeVersion = {
  id: string;
  name: string;
  createdAt: string;
  targetJobId: string;
  data: ResumeData;
};

type InterviewDraft = {
  applicationId: string;
  company: string;
  role: string;
  question: string;
  answer: string;
  followUp: string;
  uncertain: string;
};

type InterviewAction = { id: string; text: string; done: boolean };
type InterviewRecord = InterviewDraft & {
  id: string;
  createdAt: string;
  actions: InterviewAction[];
};

type Store = {
  schemaVersion: 5;
  applications: Application[];
  resume: ResumeData;
  profile: StudentProfile;
  resumeVersions: ResumeVersion[];
  interviews: InterviewRecord[];
  interviewDraft: InterviewDraft;
  savedAt: string;
};

const STORAGE_KEY = "careerloop-workspace-v2";
const JOB_AUTO_REFRESH_MS = 2 * 60 * 1000;
let localIdCounter = 0;

function nextLocalId(prefix: string) {
  localIdCounter += 1;
  return `${prefix}-${localIdCounter}-${Math.random().toString(36).slice(2, 8)}`;
}

const initialResume: ResumeData = {
  name: "",
  title: "",
  phone: "",
  email: "",
  city: "",
  summary: "",
  education: {
    school: "",
    degree: "",
    major: "",
    start: "",
    end: "",
    detail: "",
  },
  experiences: [
    {
      id: "first-experience",
      name: "",
      role: "",
      start: "",
      end: "",
      detail: "",
    },
  ],
  skills: "",
};

const initialApplications: Application[] = [];
const initialProfile: StudentProfile = { stage: "秋招", graduationYear: "", highestDegree: "本科", experienceYears: "0", internshipMonths: "", targetRoles: "", targetCities: "", strengths: "" };
const emptyInterviewDraft: InterviewDraft = { applicationId: "", company: "", role: "", question: "", answer: "", followUp: "", uncertain: "" };
const navItems: Array<{ id: View; label: string; icon: string }> = [
  { id: "dashboard", label: "求职总览", icon: "⌂" },
  { id: "jobs", label: "发现岗位", icon: "⌕" },
  { id: "resume", label: "简历工坊", icon: "▤" },
  { id: "applications", label: "投递管理", icon: "▦" },
  { id: "interview", label: "面试迭代", icon: "↻" },
];

function dateLabel() {
  return new Intl.DateTimeFormat("zh-CN", { month: "long", day: "numeric", weekday: "short" }).format(new Date());
}

function copyResume(data: ResumeData): ResumeData {
  return JSON.parse(JSON.stringify(data)) as ResumeData;
}

function resumeCompleteness(resume: ResumeData) {
  const fields = [resume.name,resume.title,resume.phone,resume.email,resume.city,resume.summary,resume.education.school,resume.education.major,resume.education.degree,resume.education.start,resume.education.end,resume.education.detail,resume.skills];
  const experienceReady = resume.experiences.some((item) => item.name.trim() && item.detail.trim());
  return Math.round(([...fields.filter((value) => value.trim()), ...(experienceReady ? ["experience"] : [])].length / 14) * 100);
}

function personalizeJob(job: Job, profile: StudentProfile, resume: ResumeData): RankedJob {
  const result = scoreForProfile(job, profile, resume.skills);
  return {
    ...job,
    match: result.score,
    reason: result.evidence.join("；"),
    eligibilityStatus: result.eligibility.status,
    eligibilityReasons: result.eligibility.reasons,
    eligibilityUnknowns: result.eligibility.unknowns,
  };
}

function interviewActions(draft: InterviewDraft): InterviewAction[] {
  const candidates: string[] = [];
  if (!/结论|首先|我的判断|核心是/.test(draft.answer)) candidates.push("把回答改写为“结论—证据—边界”的 90 秒版本");
  if (!/\d/.test(draft.answer)) candidates.push("补充一个可核验的数字、时间、规模或结果证据");
  if (!/用户|需求|场景|反馈|行为/.test(draft.answer)) candidates.push("把技术实现重新连接到用户、场景和产品决策");
  if (draft.followUp.trim()) candidates.push(`单独回答追问：“${draft.followUp.trim().slice(0,42)}${draft.followUp.trim().length>42?"…":""}”`);
  if (draft.uncertain.trim()) candidates.push(`验证不确定项：${draft.uncertain.trim().slice(0,48)}${draft.uncertain.trim().length>48?"…":""}`);
  candidates.push("连续练习三次“怎么知道—有何反例—何时停止”追问");
  return [...new Set(candidates)].slice(0,3).map((text,index)=>({id:`action-${index}-${Math.random().toString(36).slice(2,7)}`,text,done:false}));
}

function interviewHypotheses(record: InterviewDraft) {
  const hypotheses: Array<{title:string;detail:string}> = [];
  if (record.answer.length > 220) hypotheses.push({title:"回答可能过长",detail:"信息密度较高，先给结论，再保留一到两个最强证据。"});
  if (!/\d/.test(record.answer)) hypotheses.push({title:"证据可能不够可核验",detail:"回答中没有数字、时间、规模或结果信号，容易停留在主张层。"});
  if (!/用户|需求|场景|反馈|行为/.test(record.answer)) hypotheses.push({title:"可能没有连接用户场景",detail:"技术或执行细节尚未说明服务了谁、解决什么问题、如何判断有效。"});
  if (!record.followUp.trim()) hypotheses.push({title:"追问链记录不足",detail:"缺少面试官后续追问，暂时无法判断哪个主张最需要补证据。"});
  return hypotheses.slice(0,2).length ? hypotheses.slice(0,2) : [{title:"结构基本完整",detail:"下一步重点验证证据是否真实、边界是否清楚。"}];
}

function relevanceLabel(score: number) {
  return score >= 75 ? "高相关" : score >= 55 ? "中相关" : "可拓展";
}

function eligibilityLabel(status: EligibilityStatus) {
  return status === "eligible" ? "资格符合" : status === "unknown" ? "部分待核验" : "资格不符";
}

function profileReady(profile: StudentProfile) {
  return Boolean(/^20\d{2}$/.test(profile.graduationYear.trim()) && profile.targetRoles.trim() && profile.targetCities.trim());
}

function useEscapeDismiss(onClose: () => void) {
  useEffect(() => {
    const dismiss = (event: KeyboardEvent) => { if (event.key === "Escape") onClose(); };
    window.addEventListener("keydown", dismiss);
    return () => window.removeEventListener("keydown", dismiss);
  }, [onClose]);
}

function normalizeStore(data: Partial<Store> & { interview?: InterviewDraft }): Store {
  const legacyDemoIds = new Set(["a1","a2","a3"]);
  const normalizedResume = copyResume(data.resume ?? initialResume);
  const legacyProfile = data.profile;
  const isLegacyAuthorProfile = data.schemaVersion !== 5 && legacyProfile?.graduationYear === "2027" && legacyProfile.highestDegree === "硕士" && legacyProfile.targetRoles === "产品经理, AI 产品经理, 数据产品" && legacyProfile.targetCities === "北京, 上海, 深圳, 杭州" && legacyProfile.strengths === "AI, 数据分析, 能源, 工业软件";
  const normalizedProfile = isLegacyAuthorProfile ? initialProfile : { ...initialProfile, ...(legacyProfile ?? {}) };
  if (normalizedResume.name === "同学") normalizedResume.name = "";
  if (normalizedResume.title === "产品经理 / 数据产品 / 技术产品") normalizedResume.title = "";
  normalizedResume.experiences = normalizedResume.experiences.map((item) => ({
    ...item,
    name:item.name === "新项目 / 经历" ? "" : item.name,
    role:item.role === "你的角色" ? "" : item.role,
    detail:item.detail === "用行动 + 方法 + 结果描述这段经历。" ? "" : item.detail,
  }));
  return {
    schemaVersion: 5,
    applications: (data.applications ?? initialApplications).filter((item)=>!legacyDemoIds.has(item.id)).map((item) => ({
      ...item,
      jobId: item.jobId ?? "",
      resumeVersionId: item.resumeVersionId ?? "",
      history: Array.isArray(item.history) && item.history.length ? item.history : [{ id:nextLocalId("event"), status:item.status, at:item.appliedAt || data.savedAt || new Date().toISOString(), note:"从旧版记录迁移" }],
    })),
    resume: normalizedResume,
    profile: normalizedProfile,
    resumeVersions: data.resumeVersions ?? [],
    interviews: data.interviews ?? [],
    interviewDraft: data.interviewDraft ?? data.interview ?? emptyInterviewDraft,
    savedAt: data.savedAt ?? new Date(0).toISOString(),
  };
}

export default function Home() {
  const [view, setView] = useState<View>("dashboard");
  const [applications, setApplications] = useState<Application[]>(initialApplications);
  const [resume, setResume] = useState<ResumeData>(initialResume);
  const [profile, setProfile] = useState<StudentProfile>(initialProfile);
  const [resumeVersions, setResumeVersions] = useState<ResumeVersion[]>([]);
  const [interviews, setInterviews] = useState<InterviewRecord[]>([]);
  const [interviewDraft, setInterviewDraft] = useState<InterviewDraft>(emptyInterviewDraft);
  const [hydrated, setHydrated] = useState(false);
  const [jobSearch, setJobSearch] = useState("");
  const [jobFilter, setJobFilter] = useState("全部");
  const [dynamicJobs, setDynamicJobs] = useState<Job[]>([]);
  const [jobPortals, setJobPortals] = useState<JobPortal[]>([]);
  const [jobSources, setJobSources] = useState<JobSourceStatus[]>([]);
  const [jobMeta, setJobMeta] = useState<JobMeta | null>(null);
  const [jobsLoading, setJobsLoading] = useState(false);
  const [jobsError, setJobsError] = useState("");
  const [showIneligible, setShowIneligible] = useState(false);
  const [applicationSearch, setApplicationSearch] = useState("");
  const [applicationFilter, setApplicationFilter] = useState<ApplicationStatus | "全部">("全部");
  const [resumeTemplate, setResumeTemplate] = useState<"classic" | "modern">("classic");
  const [resumeVersionName, setResumeVersionName] = useState("");
  const [resumeTargetJobId, setResumeTargetJobId] = useState("");
  const [resumeTab, setResumeTab] = useState<"basic" | "education" | "experience" | "skills">("basic");
  const [selectedApplication, setSelectedApplication] = useState<Application | null>(null);
  const [showAddApplication, setShowAddApplication] = useState(false);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [pendingApplicationId, setPendingApplicationId] = useState("");
  const [storageWarning, setStorageWarning] = useState("");
  const [saveState, setSaveState] = useState<"saving" | "saved" | "error">("saved");
  const [pendingImport, setPendingImport] = useState<WorkspaceBackup | null>(null);
  const [toast, setToast] = useState("");
  const backupInputRef = useRef<HTMLInputElement>(null);

  const notify = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(""), 2200);
  }, []);

  /* eslint-disable react-hooks/set-state-in-effect */
  useEffect(() => {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (stored) {
      try {
        const data = normalizeStore(JSON.parse(stored) as Partial<Store> & {interview?:InterviewDraft});
        setApplications(data.applications);
        setResume(data.resume);
        setProfile(data.profile);
        setResumeVersions(data.resumeVersions);
        setInterviews(data.interviews);
        setInterviewDraft(data.interviewDraft);
        setShowOnboarding(!profileReady(data.profile));
      } catch {
        const recoveryKey = `${STORAGE_KEY}-recovery-${new Date().toISOString().replace(/[:.]/g,"-")}`;
        try { window.localStorage.setItem(recoveryKey, stored); } catch { /* keep the original value when recovery storage is unavailable */ }
        window.localStorage.removeItem(STORAGE_KEY);
        setStorageWarning("检测到无法读取的旧数据，原始内容已保留为恢复副本。请先导出或导入备份，不会静默覆盖。");
        setShowOnboarding(true);
      }
    } else setShowOnboarding(true);
    setHydrated(true);
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect */

  useEffect(() => {
    if (!hydrated) return;
    const markSaving = window.setTimeout(() => setSaveState("saving"), 0);
    const timer = window.setTimeout(() => {
      const data: Store = { schemaVersion:5, applications, resume, profile, resumeVersions, interviews, interviewDraft, savedAt: new Date().toISOString() };
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
        setSaveState("saved");
      } catch {
        setSaveState("error");
        setStorageWarning("本机存储失败，可能是空间不足或浏览器禁止了站点存储。请立即导出备份。");
      }
    }, 300);
    return () => {
      window.clearTimeout(markSaving);
      window.clearTimeout(timer);
    };
  }, [applications, resume, profile, resumeVersions, interviews, interviewDraft, hydrated]);

  useEffect(() => {
    const warnForAnotherTab = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY && event.newValue) setStorageWarning("另一个标签页更新了工作区。为避免覆盖，请刷新后继续编辑。");
    };
    window.addEventListener("storage", warnForAnotherTab);
    return () => window.removeEventListener("storage", warnForAnotherTab);
  }, []);

  const workspaceSnapshot = (): Store => ({ schemaVersion:5, applications, resume, profile, resumeVersions, interviews, interviewDraft, savedAt: new Date().toISOString() });

  const exportWorkspace = () => {
    const blob = new Blob([JSON.stringify(workspaceSnapshot(), null, 2)], { type:"application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `careerloop-backup-${new Date().toISOString().slice(0,10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
    notify("本机数据备份已导出");
  };

  const chooseBackupFile = async (file?: File) => {
    if (!file) return;
    try {
      const parsed = parseWorkspaceBackup(await file.text());
      setPendingImport(parsed);
    } catch (error) {
      notify(error instanceof Error ? error.message : "备份无法读取");
    } finally {
      if (backupInputRef.current) backupInputRef.current.value = "";
    }
  };

  const restoreWorkspace = (mode: "merge" | "replace") => {
    if (!pendingImport) return;
    try {
      const source = mode === "merge"
        ? mergeWorkspaceBackup(parseWorkspaceBackup(workspaceSnapshot()), pendingImport)
        : pendingImport;
      const restored = normalizeStore(source as unknown as Partial<Store> & { interview?: InterviewDraft });
      setApplications(restored.applications);
      setResume(restored.resume);
      setProfile(restored.profile);
      setResumeVersions(restored.resumeVersions);
      setInterviews(restored.interviews);
      setInterviewDraft(restored.interviewDraft);
      setPendingImport(null);
      setStorageWarning("");
      setShowOnboarding(!profileReady(restored.profile));
      notify(mode === "merge" ? "备份已合并，重复记录按 ID 去重" : "工作区已从备份完整恢复");
    } catch (error) {
      notify(error instanceof Error ? error.message : "恢复失败，当前数据未改动");
    }
  };

  const loadJobs = useCallback(async (force = false, page = 1, append = false, silent = false) => {
    setJobsLoading(true);
    setJobsError("");
    try {
      const params = new URLSearchParams({ page:String(page), limit:"50", stage:profile.stage, category:jobFilter });
      if (jobSearch.trim()) params.set("q", jobSearch.trim());
      if (force) params.set("refresh", "1");
      const response = await fetch(`/api/jobs?${params.toString()}`, { cache: force ? "no-store" : "default" });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const result = await response.json() as { jobs: Job[]; portals: JobPortal[]; sources: JobSourceStatus[]; meta: JobMeta };
      setDynamicJobs((current) => {
        if (!append) return result.jobs;
        const unique = new Map([...current, ...result.jobs].map((job) => [job.id, job]));
        return [...unique.values()];
      });
      setJobPortals(result.portals);
      setJobSources(result.sources);
      setJobMeta(result.meta);
      if (force && !silent) notify(`已向公开职位源核验：当前条件下 ${result.meta.total} 个职位`);
    } catch {
      if (!append) setDynamicJobs([]);
      setJobsError("实时职位源暂时不可用。官网入口仍可使用，但不会被计入岗位数量。");
    } finally { setJobsLoading(false); }
  }, [jobFilter, jobSearch, notify, profile.stage]);

  useEffect(() => {
    if (view !== "jobs") return;
    const timer = window.setTimeout(() => void loadJobs(false, 1, false), 320);
    return () => window.clearTimeout(timer);
  }, [view, loadJobs]);

  useEffect(() => {
    if (view !== "jobs") return;
    const refreshIfStale = () => {
      const age = jobMeta ? Date.now() - new Date(jobMeta.generatedAt).getTime() : 0;
      if (document.visibilityState !== "visible" || !navigator.onLine || jobsLoading || age < JOB_AUTO_REFRESH_MS) return;
      void loadJobs(true, 1, false, true);
    };
    const interval = window.setInterval(refreshIfStale, JOB_AUTO_REFRESH_MS);
    document.addEventListener("visibilitychange", refreshIfStale);
    window.addEventListener("online", refreshIfStale);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", refreshIfStale);
      window.removeEventListener("online", refreshIfStale);
    };
  }, [jobMeta, jobsLoading, loadJobs, view]);

  const go = (next: View) => {
    setView(next);
    setSelectedApplication(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const rankedJobs = useMemo(() => dynamicJobs.map((job) => personalizeJob(job,profile,resume)).sort((a,b)=>
    Number(a.eligibilityStatus === "ineligible") - Number(b.eligibilityStatus === "ineligible") || b.match-a.match
  ), [dynamicJobs,profile,resume]);
  const completeness = useMemo(() => resumeCompleteness(resume), [resume]);

  const filteredJobs = rankedJobs.filter((job) => showIneligible || job.eligibilityStatus !== "ineligible");

  const filteredApplications = applications.filter((item) => {
    const matchesText = `${item.company}${item.title}${item.city}`.toLowerCase().includes(applicationSearch.toLowerCase());
    return matchesText && (applicationFilter === "全部" || item.status === applicationFilter);
  });

  const pipeline = useMemo(() => ({
    active: applications.filter((a) => !["不合适", "Offer", "已收藏"].includes(a.status)).length,
    interview: applications.filter((a) => a.status === "面试").length,
    offer: applications.filter((a) => a.status === "Offer").length,
    saved: applications.filter((a) => a.status === "已收藏").length,
  }), [applications]);

  const loopMetrics = useMemo(() => {
    const submitted = applications.filter((item) => ["已投递","笔试","面试","Offer"].includes(item.status));
    const active = applications.filter((item) => !["已收藏","Offer","不合适"].includes(item.status));
    const progressed = submitted.filter((item) => ["笔试","面试","Offer"].includes(item.status));
    const percentage = (count: number, total: number) => total ? Math.round((count / total) * 100) : 0;
    return {
      submitted: submitted.length,
      resumeLinkedRate: percentage(submitted.filter((item)=>item.resumeVersionId).length, submitted.length),
      nextActionRate: percentage(active.filter((item)=>item.nextAt).length, active.length),
      progressRate: percentage(progressed.length, submitted.length),
    };
  }, [applications]);

  const applicationEvent = (status: ApplicationStatus, note: string): ApplicationHistoryEvent => ({ id:nextLocalId("event"), status, at:new Date().toISOString(), note });

  const jobSnapshot = (job: Job): ApplicationJobSnapshot => ({ company:job.company, title:job.title, city:job.city, source:job.source, sourceUrl:job.sourceUrl, posted:job.posted, deadline:job.deadline, qualificationSummary:job.qualificationSummary, lastCheckedAt:job.lastCheckedAt });

  const saveJob = (job: Job, status: ApplicationStatus = "已收藏") => {
    const targetIdentity = applicationIdentity(job);
    const existing = applications.find((item) => applicationIdentity({ id:item.jobId || undefined, company:item.company, title:item.title, city:item.city }) === targetIdentity);
    if (existing) {
      const nextStatus = existing.status === "已收藏" && status === "待投递" ? status : existing.status;
      setApplications(applications.map((item) => item.id === existing.id ? { ...item, status:nextStatus, jobSnapshot:jobSnapshot(job), history:nextStatus !== item.status ? [...item.history,applicationEvent(nextStatus,"从职位页开始申请")] : item.history } : item));
      notify(nextStatus !== existing.status ? "已转为待投递，并保留职位快照" : "岗位已在清单中");
      return existing.id;
    }
    const latestVersion = resumeVersions[0];
    const id = nextLocalId("app");
    setApplications([{ id, jobId:job.id, company: job.company, title: job.title, city: job.city, status, sourceUrl: job.sourceUrl, appliedAt: status === "已投递" ? new Date().toISOString().slice(0,10) : "", nextAt: "", resumeVersion: latestVersion?.name ?? "未关联简历版本", resumeVersionId: latestVersion?.id ?? "", notes: `来自${job.source}，岗位信息以招聘官网为准。`, history:[applicationEvent(status,status === "待投递" ? "从职位页开始申请" : "收藏真实岗位")], jobSnapshot:jobSnapshot(job) }, ...applications]);
    notify(status === "待投递" ? "已创建待投递任务并保留职位快照" : "岗位已收藏");
    return id;
  };

  const openJob = (job: Job) => {
    const safeUrl = normalizeExternalUrl(job.sourceUrl);
    if (!safeUrl) return notify("该职位链接无效，已阻止打开");
    const applicationId = saveJob(job,"待投递");
    setPendingApplicationId(applicationId);
    window.open(safeUrl, "_blank", "noopener,noreferrer");
  };

  const openPortal = (portal: JobPortal) => {
    const safeUrl = normalizeExternalUrl(portal.sourceUrl);
    if (!safeUrl) return notify("该招聘入口链接无效，已阻止打开");
    window.open(safeUrl, "_blank", "noopener,noreferrer");
  };

  const updateApplication = (id: string, patch: Partial<Application>) => {
    const applyPatch = (item: Application) => {
      if (item.id !== id) return item;
      const statusChanged = patch.status && patch.status !== item.status;
      return { ...item, ...patch, history:statusChanged ? [...item.history,applicationEvent(patch.status as ApplicationStatus,"手动更新投递状态")] : item.history };
    };
    setApplications(applications.map(applyPatch));
    setSelectedApplication((current) => current?.id === id ? applyPatch(current) : current);
  };

  const addExperience = () => {
    setResume({ ...resume, experiences: [...resume.experiences, { id: nextLocalId("exp"), name: "", role: "", start: "", end: "", detail: "" }] });
  };

  const removeExperience = (id: string) => {
    if (resume.experiences.length <= 1) return notify("至少保留一段经历");
    setResume({ ...resume, experiences: resume.experiences.filter((item) => item.id !== id) });
  };

  const saveResumeVersion = () => {
    if (!resume.name.trim() || !resume.title.trim() || !resume.experiences.some((item)=>item.name.trim()&&item.detail.trim())) return notify("请先填写姓名、目标方向和至少一段完整经历");
    const name = resumeVersionName.trim() || `简历版本 ${resumeVersions.length+1}`;
    const version: ResumeVersion = { id:nextLocalId("resume"), name, createdAt:new Date().toISOString(), targetJobId:resumeTargetJobId, data:copyResume(resume) };
    setResumeVersions([version,...resumeVersions]);
    if (resumeTargetJobId) {
      const targetApplication = applications.find((item)=>item.jobId===resumeTargetJobId || item.id===resumeTargetJobId);
      if (targetApplication) setApplications(applications.map((item)=>item.id===targetApplication.id?{...item,resumeVersionId:version.id,resumeVersion:version.name}:item));
    }
    setResumeVersionName(name);
    notify(`已保存${resumeTargetJobId ? "目标岗位" : "通用"}快照：${name}`);
  };

  const restoreResumeVersion = (id: string) => {
    const version = resumeVersions.find((item)=>item.id===id);
    if (!version) return;
    setResume(copyResume(version.data));
    setResumeVersionName(version.name);
    setResumeTargetJobId(version.targetJobId);
    notify(`已载入：${version.name}`);
  };

  const printResume = () => {
    document.body.classList.add("printing-resume");
    window.print();
    window.setTimeout(() => document.body.classList.remove("printing-resume"), 300);
  };

  const clearResume = () => {
    if (!window.confirm("确定清空当前正在编辑的简历吗？已保存的历史版本不会被删除。")) return;
    setResume(copyResume(initialResume));
    setResumeVersionName("");
    notify("当前简历已清空，历史版本仍可恢复");
  };

  if (!hydrated) return <main className="loading">正在打开你的求职工作台…</main>;

  return (
    <main className="product-shell">
      <aside className="sidebar">
        <button className="logo" onClick={() => go("dashboard")}><span>迭</span><div><b>迭代面</b><small>CAREER LOOP</small></div></button>
        <nav>
          <p>工作台</p>
          {navItems.map((item) => <button key={item.id} className={view === item.id ? "active" : ""} onClick={() => go(item.id)}><i>{item.icon}</i><span>{item.label}</span>{item.id === "applications" && <em>{pipeline.active}</em>}</button>)}
        </nav>
        <section className="profile-card">
          <div className="profile-ring"><span>{resume.name.trim().slice(0,1) || "你"}</span><i style={{ "--progress": "82%" } as React.CSSProperties} /></div>
          <div><b>{resume.name.trim() || "未命名简历"}</b><small>{profile.stage} · 资料完整度 {completeness}%</small></div>
        </section>
        <div className="privacy-mini"><span>●</span><p><b>仅保存在本机</b><small>不会上传简历、投递或面试记录</small></p></div>
        <div className="privacy-actions">
          <button onClick={exportWorkspace}>导出备份</button>
          <button onClick={()=>backupInputRef.current?.click()}>导入恢复</button>
          <input ref={backupInputRef} className="visually-hidden" type="file" accept="application/json,.json" onChange={(event)=>void chooseBackupFile(event.target.files?.[0])}/>
        </div>
        <div className="privacy-legal"><Link href="/case-study">产品案例</Link><Link href="/privacy">隐私</Link><Link href="/terms">协议</Link><Link href="/sources">来源</Link></div>
      </aside>

      <section className="main-panel">
        <header className="app-header">
          <div className="mobile-brand"><b>迭代面</b><span>{navItems.find((item) => item.id === view)?.label}</span></div>
          <div className="header-search"><span>⌕</span><input aria-label="全局搜索" placeholder="搜索岗位、公司或投递记录" onFocus={() => view === "dashboard" && go("jobs")} value={view === "applications" ? applicationSearch : jobSearch} onChange={(e) => view === "applications" ? setApplicationSearch(e.target.value) : setJobSearch(e.target.value)} /></div>
          <div className="header-tools"><span className={`save-state ${saveState}`}>{saveState==="saving"?"正在保存…":saveState==="error"?"保存失败":"✓ 已保存至本机"}</span><span className="avatar" aria-hidden="true">{resume.name.trim().slice(0,1) || "你"}</span></div>
        </header>

        {storageWarning&&<div className="storage-warning" role="alert"><span>{storageWarning}</span><button onClick={exportWorkspace}>立即导出</button><button aria-label="关闭提示" onClick={()=>setStorageWarning("")}>×</button></div>}

        <div className="mobile-nav">{navItems.map((item) => <button key={item.id} className={view === item.id ? "active" : ""} onClick={() => go(item.id)}><i>{item.icon}</i><span>{item.label.slice(0,2)}</span></button>)}</div>

        {view === "dashboard" && <Dashboard resume={resume} profile={profile} applications={applications} resumeVersions={resumeVersions} interviews={interviews} completeness={completeness} pipeline={pipeline} onGo={go} onOpenApplication={(item) => { setSelectedApplication(item); setView("applications"); }} />}

        {view === "jobs" && (
          <section className="page jobs-page">
            <div className="page-title"><div><span className="kicker">CHINA STUDENT JOB SEARCH</span><h1>先判断能不能投，<br />再决定值不值得投。</h1><p>职位与官网入口分开统计；先按求职阶段过滤，再用毕业年份、学历、经验和实习时长校验资格。</p></div><div className="source-badge"><span>{jobMeta?.total ?? (jobsLoading ? "…" : 0)}</span><p><b>当前条件下真实职位</b><small>{jobMeta ? `全库 ${jobMeta.availableJobs} 个 · 另有 ${jobMeta.portalEntries} 个官网入口` : "正在连接国内职位源"}</small></p></div></div>
            <div className="job-toolbar">
              <div className="job-search"><span>⌕</span><input value={jobSearch} onChange={(e) => setJobSearch(e.target.value)} placeholder="搜索公司、岗位、城市或关键词" /></div>
              <div className="filter-row">{["全部","产品","AI 产品","数据分析","技术","运营","能源"].map((item) => <button key={item} className={jobFilter === item ? "active" : ""} onClick={() => setJobFilter(item)}>{item}</button>)}</div>
              <button className="refresh-jobs" disabled={jobsLoading} onClick={() => void loadJobs(true, 1, false)}>{jobsLoading ? "核验中…" : "↻ 立即核验"}</button>
            </div>
            {jobsError && <div className="jobs-warning">{jobsError}</div>}
            {jobMeta && jobMeta.healthySources === 0 && <div className="jobs-warning">本次没有任何来源完成实时核验，当前职位属于旧快照。请勿把“可见”理解为“仍在招聘”，申请前必须进入官网确认。</div>}
            <div className="source-health">
              <div>{jobSources.map((source) => <span key={source.name} title={source.error} className={source.stale ? "stale" : source.ok ? "ok" : "down"}><i />{source.name} · {source.stale ? `${source.count}（旧缓存）` : source.ok ? `${source.count}${source.truncated ? "（截断）" : ""}` : "不可用"}</span>)}</div>
              <small>{jobMeta ? `目录生成 ${new Date(jobMeta.generatedAt).toLocaleTimeString("zh-CN",{hour:"2-digit",minute:"2-digit",second:"2-digit"})}${jobMeta.dataAsOf ? ` · 数据截至 ${new Date(jobMeta.dataAsOf).toLocaleString("zh-CN")}` : ""} · 页面可见时每2分钟自动更新` : "正在从公开职位源首次核验"}</small>
            </div>
            <div className="result-meta"><b>已载入 {dynamicJobs.length} / {jobMeta?.total ?? 0} 个，当前显示 {filteredJobs.length} 个</b><label className="eligibility-toggle"><input type="checkbox" checked={showIneligible} onChange={(event)=>setShowIneligible(event.target.checked)} /> 显示资格不符</label></div>
            <div className="job-layout">
              <div className="job-list">
                {jobsLoading && dynamicJobs.length === 0 && <div className="jobs-loading"><span /><b>正在聚合国内真实职位…</b><p>首次加载会读取多个企业公开招聘源，并在服务器缓存结果。</p></div>}
                {filteredJobs.map((job) => {
                  const tracked = applications.find((item) => applicationIdentity({ id:item.jobId || undefined, company:item.company, title:item.title, city:item.city }) === applicationIdentity(job));
                  return <article className="job-card" key={job.id}>
                    <div className="company-logo">{job.company.slice(0,1)}</div>
                    <div className="job-main">
                      <div className="job-heading"><div><h3>{job.title}</h3><p>{job.company} · {job.city} · {job.type}</p></div><span className="match-score"><b>{relevanceLabel(job.match)}</b> 方向相关度</span></div>
                      <div className="tag-row">{job.tags.map((tag) => <span key={tag}>{tag}</span>)}</div>
                      <div className={`eligibility-badge ${job.eligibilityStatus}`}>{eligibilityLabel(job.eligibilityStatus)}<span>{job.qualificationSummary}</span></div>
                      {(job.eligibilityReasons.length > 0 || job.eligibilityUnknowns.length > 0) && <p className="qualification-detail">{[...job.eligibilityReasons,...job.eligibilityUnknowns.map((item)=>`待核验：${item}`)].join("；")}</p>}
                      <p className="match-reason"><b>相关依据</b>{job.reason}</p>
                      <div className="job-footer"><span>✓ 已从公开招聘源读取 · {job.source} · {job.posted}</span><div><button className={tracked ? "saved" : ""} onClick={() => saveJob(job)}>{tracked ? `✓ ${tracked.status}` : "＋ 收藏"}</button><button className="solid-small" onClick={() => openJob(job)}>核验并申请 ↗</button></div></div>
                    </div>
                  </article>;
                })}
                {jobMeta?.hasMore && <button className="load-more" disabled={jobsLoading} onClick={() => void loadJobs(false, jobMeta.page + 1, true)}>{jobsLoading ? "加载中…" : "继续加载下一页"}<span>剩余约 {Math.max(0,jobMeta.total-dynamicJobs.length)} 个</span></button>}
                {!jobsLoading && filteredJobs.length === 0 && <div className="empty-state"><b>没有匹配岗位</b><p>尝试更换关键词或清除筛选；当前职位池只保留国内工作地点。</p></div>}
              </div>
              <aside className="job-side">
                <div className="profile-match"><span className="kicker">学生求职画像</span><h3>先校验资格，再排序。</h3>{!profileReady(profile)&&<div className="profile-incomplete"><b>画像尚未完成</b><p>当前不会替你排除任何岗位。</p><button onClick={()=>setShowOnboarding(true)}>三步完善画像</button></div>}<label>求职阶段<select value={profile.stage} onChange={(e)=>setProfile({...profile,stage:e.target.value as StudentProfile["stage"]})}>{["秋招","校招","实习","普通求职"].map((item)=><option key={item}>{item}</option>)}</select></label><label>毕业年份<input value={profile.graduationYear} inputMode="numeric" onChange={(e)=>setProfile({...profile,graduationYear:e.target.value})}/></label><label>最高学历<select value={profile.highestDegree} onChange={(e)=>setProfile({...profile,highestDegree:e.target.value as StudentProfile["highestDegree"]})}>{["专科","本科","硕士","博士"].map((item)=><option key={item}>{item}</option>)}</select></label><label>全职经验（年）<input type="number" min="0" step="0.5" value={profile.experienceYears} onChange={(e)=>setProfile({...profile,experienceYears:e.target.value})}/></label><label>可连续实习（月）<input type="number" min="0" value={profile.internshipMonths} onChange={(e)=>setProfile({...profile,internshipMonths:e.target.value})}/></label><label>目标方向<input value={profile.targetRoles} onChange={(e)=>setProfile({...profile,targetRoles:e.target.value})}/></label><label>目标城市<input value={profile.targetCities} onChange={(e)=>setProfile({...profile,targetCities:e.target.value})}/></label><label>能力关键词<input value={profile.strengths} onChange={(e)=>setProfile({...profile,strengths:e.target.value})}/></label><small>资格结论来自公开文本抽取；“待核验”不等于符合。方向相关度只用于排序，不是录用概率。</small></div>
                <div className="safe-tip"><b>岗位来源与边界</b><p>真实职位来自企业公开招聘接口或页面；不绕过登录、验证码或访问控制。官网入口单独展示，不计入职位数量。资格、城市和截止时间仍应在申请前复核。</p></div>
              </aside>
            </div>
            {jobPortals.length > 0 && <section className="portal-directory"><div className="section-heading"><div><span className="kicker">OFFICIAL DIRECTORIES</span><h2>国内官方招聘入口</h2><p>用于继续寻找岗位，不代表存在具体职位或当前 HC。</p></div></div><div className="portal-grid">{jobPortals.map((portal)=><article key={portal.id}><span>{portal.company.slice(0,1)}</span><div><b>{portal.company}</b><p>{portal.title} · {portal.city}</p><small>{portal.disclaimer}</small></div><button onClick={()=>openPortal(portal)}>打开官网 ↗</button></article>)}</div></section>}
          </section>
        )}

        {view === "resume" && (
          <section className="resume-page">
            <div className="resume-toolbar">
              <div><span className="kicker">RESUME STUDIO</span><h1>简历工坊</h1></div>
              <div className="version-control"><label>目标岗位<select value={resumeTargetJobId} onChange={(event)=>setResumeTargetJobId(event.target.value)}><option value="">通用简历</option>{applications.map((item)=><option key={item.id} value={item.jobId||item.id}>{item.company} · {item.title}</option>)}</select></label><label>新版本名称<input placeholder="如：产品经理校招版" value={resumeVersionName} onChange={(e) => setResumeVersionName(e.target.value)} /></label><button onClick={saveResumeVersion}>保存版本</button>{resumeVersions.length>0&&<label>载入历史版本<select defaultValue="" onChange={(e)=>{restoreResumeVersion(e.target.value);e.currentTarget.value="";}}><option value="" disabled>选择版本</option>{resumeVersions.map((item)=><option key={item.id} value={item.id}>{item.name} · {new Date(item.createdAt).toLocaleDateString("zh-CN")}</option>)}</select></label>}<button className="clear-resume" onClick={clearResume}>清空当前简历</button><button className="solid-small" onClick={printResume}>打印 / 导出 PDF</button></div>
            </div>
            <div className="resume-workspace">
              <aside className="resume-editor">
                <div className="resume-tabs">{(["basic","education","experience","skills"] as const).map((id) => <button key={id} className={resumeTab === id ? "active" : ""} onClick={() => setResumeTab(id)}>{({basic:"基本信息",education:"教育经历",experience:"项目经历",skills:"技能与总结"})[id]}</button>)}</div>
                <div className="editor-scroll">
                  {resumeTab === "basic" && <div className="editor-section"><h2>基本信息</h2><div className="field-grid two"><Field label="姓名" value={resume.name} onChange={(value) => setResume({...resume,name:value})} /><Field label="目标方向" value={resume.title} onChange={(value) => setResume({...resume,title:value})} /><Field label="电话" value={resume.phone} onChange={(value) => setResume({...resume,phone:value})} /><Field label="邮箱" value={resume.email} onChange={(value) => setResume({...resume,email:value})} /><Field label="求职城市" value={resume.city} onChange={(value) => setResume({...resume,city:value})} /></div><Field label="个人总结" value={resume.summary} multiline onChange={(value) => setResume({...resume,summary:value})} /><div className="writing-tip"><b>写作检查</b><p>目标方向是否明确？总结是否包含“背景 + 差异化能力 + 正在验证的边界”？</p></div></div>}
                  {resumeTab === "education" && <div className="editor-section"><h2>教育经历</h2><div className="field-grid two"><Field label="学校" value={resume.education.school} onChange={(value) => setResume({...resume,education:{...resume.education,school:value}})} /><Field label="专业" value={resume.education.major} onChange={(value) => setResume({...resume,education:{...resume.education,major:value}})} /><Field label="学历" value={resume.education.degree} onChange={(value) => setResume({...resume,education:{...resume.education,degree:value}})} /><Field label="开始时间" value={resume.education.start} onChange={(value) => setResume({...resume,education:{...resume.education,start:value}})} /><Field label="结束时间" value={resume.education.end} onChange={(value) => setResume({...resume,education:{...resume.education,end:value}})} /></div><Field label="课程 / 研究方向" value={resume.education.detail} multiline onChange={(value) => setResume({...resume,education:{...resume.education,detail:value}})} /></div>}
                  {resumeTab === "experience" && <div className="editor-section"><div className="editor-title-row"><h2>项目经历</h2><button onClick={addExperience}>＋ 添加经历</button></div>{resume.experiences.map((exp,index) => <article className="experience-editor" key={exp.id}><div><b>经历 {index+1}</b><button onClick={() => removeExperience(exp.id)}>删除</button></div><div className="field-grid two"><Field label="项目 / 组织" value={exp.name} onChange={(value) => setResume({...resume,experiences:resume.experiences.map((item) => item.id === exp.id ? {...item,name:value}:item)})} /><Field label="你的角色" value={exp.role} onChange={(value) => setResume({...resume,experiences:resume.experiences.map((item) => item.id === exp.id ? {...item,role:value}:item)})} /><Field label="开始" value={exp.start} onChange={(value) => setResume({...resume,experiences:resume.experiences.map((item) => item.id === exp.id ? {...item,start:value}:item)})} /><Field label="结束" value={exp.end} onChange={(value) => setResume({...resume,experiences:resume.experiences.map((item) => item.id === exp.id ? {...item,end:value}:item)})} /></div><Field label="经历描述" value={exp.detail} multiline onChange={(value) => setResume({...resume,experiences:resume.experiences.map((item) => item.id === exp.id ? {...item,detail:value}:item)})} /></article>)}</div>}
                  {resumeTab === "skills" && <div className="editor-section"><h2>技能与总结</h2><Field label="技能清单（每行一类）" value={resume.skills} multiline onChange={(value) => setResume({...resume,skills:value})} /><div className="writing-tip warn"><b>真实性边界</b><p>没有做过的用户访谈、增长数据或商业结果不要写入简历。可以写“设计验证计划”，不能写“已验证”。</p></div></div>}
                </div>
              </aside>
              <section className="resume-preview-wrap">
                <div className="preview-controls"><span>实时预览 · 空白字段不会进入成稿</span><div><button className={resumeTemplate === "classic" ? "active" : ""} onClick={() => setResumeTemplate("classic")}>清新单栏</button><button className={resumeTemplate === "modern" ? "active" : ""} onClick={() => setResumeTemplate("modern")}>专业双栏</button></div><em>A4 · 已保存 {resumeVersions.length} 个版本</em></div>
                <ResumePreview resume={resume} template={resumeTemplate} />
              </section>
            </div>
          </section>
        )}

        {view === "applications" && (
          <section className="page applications-page">
            <div className="page-title compact"><div><span className="kicker">APPLICATION TRACKER</span><h1>投递管理</h1><p>把下一步时间写清楚，比“已投递”三个字更重要。</p></div><button className="primary-action" onClick={() => setShowAddApplication(true)}>＋ 手动添加岗位</button></div>
            <div className="pipeline-cards"><div><span>进行中</span><strong>{pipeline.active}</strong><small>待投递至面试</small></div><div><span>面试中</span><strong>{pipeline.interview}</strong><small>需要准备与复盘</small></div><div><span>Offer</span><strong>{pipeline.offer}</strong><small>等待你的第一个结果</small></div><div><span>本周动作</span><strong>{applications.filter((a) => a.nextAt).length}</strong><small>有明确下一步</small></div></div>
            <div className="loop-health"><div><span className="kicker">CLOSED-LOOP QUALITY</span><b>不是只数投递量，也检查过程数据能否用于复盘。</b></div><dl><div><dt>{loopMetrics.submitted}</dt><dd>真实投递</dd></div><div><dt>{loopMetrics.resumeLinkedRate}%</dt><dd>关联简历快照</dd></div><div><dt>{loopMetrics.nextActionRate}%</dt><dd>进行中有下一步</dd></div><div><dt>{loopMetrics.progressRate}%</dt><dd>进入笔试及以后</dd></div></dl></div>
            <div className="table-toolbar"><div className="table-filters">{(["全部","待投递","已投递","笔试","面试","Offer"] as const).map((status) => <button key={status} className={applicationFilter === status ? "active" : ""} onClick={() => setApplicationFilter(status)}>{status}<span>{status === "全部" ? applications.length : applications.filter((a) => a.status === status).length}</span></button>)}</div><div className="mini-search">⌕<input value={applicationSearch} onChange={(e) => setApplicationSearch(e.target.value)} placeholder="搜索投递" /></div></div>
            <div className="application-table">
              <div className="application-row table-head"><span>公司与岗位</span><span>状态</span><span>投递日期</span><span>下一步</span><span>简历版本</span><span></span></div>
              {filteredApplications.map((item) => <div className="application-row" key={item.id}><span className="application-company"><i>{item.company.slice(0,1)}</i><p><b>{item.company}</b><small>{item.title} · {item.city}</small></p></span><span><select className={`status-select s-${item.status}`} value={item.status} onChange={(e) => updateApplication(item.id,{status:e.target.value as ApplicationStatus,appliedAt:["已投递","笔试","面试","Offer"].includes(e.target.value)&&!item.appliedAt?new Date().toISOString().slice(0,10):item.appliedAt})}>{["已收藏","待投递","已投递","笔试","面试","Offer","不合适"].map((status) => <option key={status}>{status}</option>)}</select></span><span>{item.appliedAt || "—"}</span><span className={item.nextAt ? "next-date" : "muted"}>{item.nextAt || "未设置"}</span><span>{item.resumeVersion}</span><span><button className="row-action" onClick={() => setSelectedApplication(item)}>详情 →</button></span></div>)}
              {filteredApplications.length === 0 && <div className="empty-state"><b>没有符合条件的投递</b><p>调整筛选，或从“发现岗位”中加入一个真实岗位。</p></div>}
            </div>
          </section>
        )}

        {view === "interview" && <InterviewWorkspace draft={interviewDraft} setDraft={setInterviewDraft} records={interviews} setRecords={setInterviews} applications={applications.filter((a) => a.status === "面试")} notify={notify} />}

        <footer className="product-footer"><span>迭代面 · 学生求职行动工作台</span><nav aria-label="产品与数据说明"><Link href="/case-study">产品案例</Link><Link href="/privacy">隐私政策</Link><Link href="/terms">用户协议</Link><Link href="/sources">岗位来源</Link></nav></footer>
      </section>

      {selectedApplication && <ApplicationDrawer item={selectedApplication} versions={resumeVersions} onClose={() => setSelectedApplication(null)} onUpdate={(patch) => updateApplication(selectedApplication.id,patch)} onDelete={() => { if (!window.confirm("确定删除这条投递记录吗？删除后只能从备份恢复。")) return; setApplications(applications.filter((a) => a.id !== selectedApplication.id)); setSelectedApplication(null); notify("投递记录已删除"); }} onInterview={() => { setInterviewDraft({...emptyInterviewDraft,applicationId:selectedApplication.id,company:selectedApplication.company,role:selectedApplication.title}); setSelectedApplication(null); setView("interview"); }} />}
      {showAddApplication && <AddApplicationModal onClose={() => setShowAddApplication(false)} onSubmit={(item) => { const manualKey=applicationIdentity({ company:item.company,title:item.title,city:item.city }); const duplicate=applications.some((current)=>applicationIdentity({ company:current.company,title:current.title,city:current.city })===manualKey); if(duplicate){notify("同一公司、岗位和城市的记录已存在");return;} setApplications([item,...applications]); setShowAddApplication(false); notify("岗位已加入投递看板"); }} resumeVersion={resumeVersions[0]} />}
      {pendingApplicationId && applications.find((item)=>item.id===pendingApplicationId) && <ApplyConfirmationModal item={applications.find((item)=>item.id===pendingApplicationId) as Application} versions={resumeVersions} onClose={()=>setPendingApplicationId("")} onConfirm={(resumeVersionId,nextAt)=>{const version=resumeVersions.find((item)=>item.id===resumeVersionId);updateApplication(pendingApplicationId,{status:"已投递",appliedAt:new Date().toISOString().slice(0,10),nextAt,resumeVersionId:version?.id??"",resumeVersion:version?.name??"外部简历（未留快照）"});setPendingApplicationId("");notify("已记录真实投递，并设置下一步");}} />}
      {showOnboarding&&<ProfileOnboarding current={profile} onClose={()=>setShowOnboarding(false)} onSave={(value)=>{setProfile(value);setShowOnboarding(false);notify("求职画像已保存，岗位将按资格与方向重新排序");}} />}
      {pendingImport&&<ImportBackupModal backup={pendingImport} onClose={()=>setPendingImport(null)} onMerge={()=>restoreWorkspace("merge")} onReplace={()=>restoreWorkspace("replace")}/>}
      {toast && <div className="toast" role="status">{toast}</div>}
    </main>
  );
}

function Dashboard({ resume, profile, applications, resumeVersions, interviews, completeness, pipeline, onGo, onOpenApplication }: { resume: ResumeData; profile:StudentProfile; applications: Application[]; resumeVersions:ResumeVersion[]; interviews:InterviewRecord[]; completeness:number; pipeline: {active:number;interview:number;offer:number;saved:number}; onGo:(view:View)=>void; onOpenApplication:(item:Application)=>void }) {
  const today = new Date().toISOString().slice(0,10);
  const weekAgo = new Date(new Date().getTime()-6*86400000).toISOString().slice(0,10);
  const appliedThisWeek = applications.filter((item)=>item.appliedAt && item.appliedAt>=weekAgo).length;
  const weeklyGoal = 5;
  const nextItems = applications.filter((item) => item.nextAt).sort((a,b) => a.nextAt.localeCompare(b.nextAt)).slice(0,4);
  const overdue = applications.filter((item)=>item.nextAt && item.nextAt<today && !["Offer","不合适"].includes(item.status));
  const missingNext = applications.filter((item)=>!["已收藏","Offer","不合适"].includes(item.status)&&!item.nextAt);
  const incompleteActions = interviews.flatMap((item)=>item.actions).filter((item)=>!item.done).length;
  const hour = new Date().getHours();
  const greeting = hour<11?"早上好":hour<18?"下午好":"晚上好";
  const displayName = resume.name.trim() && resume.name.trim()!=="同学" ? resume.name.replace("同学","") : "同学";
  const priority = !profileReady(profile)
    ? {title:"先建立真实求职画像，再让系统参与筛选。",detail:"填写毕业年份、目标方向和城市；信息不完整时只浏览岗位，不做排除判断。",view:"jobs" as View,action:"完善求职画像"}
    : applications.length===0
    ? {title:"选择一个真实岗位，建立第一条求职记录。",detail:`当前目标是 ${profile.stage} · ${profile.targetRoles}。先验证岗位资格，不追求收藏数量。`,view:"jobs" as View,action:"寻找真实岗位"}
    : resumeVersions.length===0
      ? {title:"保存第一份不可变的简历快照。",detail:"投递必须关联当时使用的简历版本，后续才能比较回复率。",view:"resume" as View,action:"保存简历快照"}
      : overdue.length>0
        ? {title:`处理 ${overdue.length} 个已经过期的下一步。`,detail:"更新真实进展，或把不再推进的岗位标记为不合适。",view:"applications" as View,action:"处理过期事项"}
        : missingNext.length>0
          ? {title:`为 ${missingNext.length} 个进行中岗位设置下一步。`,detail:"没有下一步日期的投递无法形成可执行节奏。",view:"applications" as View,action:"设置下一步"}
          : {title:"继续完成一份有针对性的真实投递。",detail:"选择岗位、关联简历快照，并记录下一步日期。",view:"applications" as View,action:"查看投递看板"};
  const insight = interviews.length===0
    ? {title:"还没有真实面试样本。",detail:"完成面试后记录原问题、回答和追问，系统才会生成针对性的改进行动。"}
    : incompleteActions>0
      ? {title:`还有 ${incompleteActions} 项面试改进未完成。`,detail:"先完成已有行动，再增加新的分析，避免复盘变成信息堆积。"}
      : {title:`已经完成 ${interviews.length} 次面试复盘。`,detail:"下一步比较重复问题和实际结果，判断改进是否有效。"};
  return <section className="page dashboard-page">
    <div className="dashboard-hero"><div><span className="date-label">{dateLabel()}</span><h1>{greeting}，{displayName}。</h1><p>面向学生的求职行动工作台：岗位、简历版本、投递结果和面试改进必须相互关联。</p></div><div className="week-progress"><span>本周真实投递</span><div><i style={{width:`${Math.min(100,appliedThisWeek/weeklyGoal*100)}%`}} /></div><b>{appliedThisWeek} / {weeklyGoal} 次</b></div></div>
    <div className="focus-grid">
      <article className="focus-main"><div className="focus-label"><span>下一项真实动作</span><em>{profile.stage} · {profile.graduationYear} 届</em></div><h2>{priority.title}</h2><p>{priority.detail}</p><div><button className="primary-action" onClick={() => onGo(priority.view)}>{priority.action} →</button><button className="quiet-action" onClick={() => onGo("jobs")}>查看目标岗位</button></div></article>
      <div className="metric-stack"><article><span>进行中投递</span><strong>{pipeline.active}</strong><small>其中 {pipeline.interview} 个进入面试</small></article><article><span>简历完整度</span><strong>{completeness}<em>%</em></strong><small>{resumeVersions.length} 个已保存版本快照</small></article></div>
    </div>
    <div className="dashboard-columns">
      <section className="next-section"><div className="section-heading"><div><span className="kicker">NEXT ACTIONS</span><h2>下一步动作</h2></div><button onClick={() => onGo("applications")}>查看全部 →</button></div><div className="timeline-list">{nextItems.map((item,index) => <button key={item.id} onClick={() => onOpenApplication(item)}><span className={item.nextAt<today||index===0?"urgent":""}>{item.nextAt.slice(5).replace("-","/")}</span><div><b>{item.company} · {item.title}</b><small>{item.notes || "打开详情设置下一步"}</small></div><em>{item.status}</em></button>)}{nextItems.length===0&&<div className="empty-state"><b>还没有下一步事项</b><p>添加真实岗位并设置日期后，这里会形成行动时间线。</p></div>}</div></section>
      <aside className="quick-section"><div className="section-heading"><div><span className="kicker">QUICK START</span><h2>快速开始</h2></div></div><button onClick={() => onGo("jobs")}><i>⌕</i><div><b>发现目标岗位</b><small>学生资格与个性化排序</small></div><span>→</span></button><button onClick={() => onGo("resume")}><i>▤</i><div><b>保存简历快照</b><small>每次投递关联真实版本</small></div><span>→</span></button><button onClick={() => onGo("interview")}><i>↻</i><div><b>复盘刚结束的面试</b><small>保存历史与改进行动</small></div><span>→</span></button></aside>
    </div>
    <section className="insight-banner"><div><span>基于真实数据</span><h3>{insight.title}</h3><p>{insight.detail}</p></div><button onClick={() => onGo("interview")}>查看面试记录 →</button></section>
  </section>;
}

function Field({ label, value, onChange, multiline=false }: { label:string; value:string; onChange:(value:string)=>void; multiline?:boolean }) {
  return <label className="field"><span>{label}</span>{multiline ? <textarea rows={5} value={value} onChange={(e) => onChange(e.target.value)} /> : <input value={value} onChange={(e) => onChange(e.target.value)} />}</label>;
}

function ResumePreview({ resume, template }: { resume:ResumeData; template:"classic"|"modern" }) {
  const contacts = [{label:"手机",value:resume.phone},{label:"邮箱",value:resume.email},{label:"城市",value:resume.city}].filter((item)=>item.value.trim());
  const education = Object.values(resume.education).some((value)=>value.trim());
  const experiences = resume.experiences.filter((item)=>[item.name,item.role,item.start,item.end,item.detail].some((value)=>value.trim()));
  const hasContent = Boolean(resume.name.trim() || resume.title.trim() || contacts.length || resume.summary.trim() || education || experiences.length || resume.skills.trim());
  const dateRange = (start:string,end:string) => [start,end].filter(Boolean).join(" — ");
  return <article className={`resume-paper ${template}`} id="resume-print-area">
    <div className="resume-accent" />
    <header>
      <span className={`resume-monogram ${resume.name.trim()?"":"resume-placeholder"}`}>{resume.name.trim().slice(0,1) || "名"}</span>
      <div className="resume-identity"><h1 className={resume.name.trim()?"":"resume-placeholder"}>{resume.name.trim() || "你的姓名"}</h1><p className={resume.title.trim()?"":"resume-placeholder"}>{resume.title.trim() || "目标岗位"}</p></div>
      {contacts.length>0&&<ul>{contacts.map((item)=><li key={item.label}><span>{item.label}</span>{item.value}</li>)}</ul>}
    </header>
    <div className="resume-body">
      <aside className="resume-side">
        {resume.summary.trim()&&<section><h2><span>01</span>个人优势</h2><p>{resume.summary}</p></section>}
        {resume.skills.trim()&&<section><h2><span>02</span>专业技能</h2><p className="skill-lines">{resume.skills}</p></section>}
      </aside>
      <div className="resume-content">
        {education&&<section><h2><span>03</span>教育经历</h2><div className="resume-entry"><div><h3>{resume.education.school}</h3><b>{[resume.education.major,resume.education.degree].filter(Boolean).join(" · ")}</b></div>{dateRange(resume.education.start,resume.education.end)&&<time>{dateRange(resume.education.start,resume.education.end)}</time>}{resume.education.detail&&<p>{resume.education.detail}</p>}</div></section>}
        {experiences.length>0&&<section><h2><span>04</span>项目 / 实践经历</h2>{experiences.map((exp) => <div className="resume-entry" key={exp.id}><div><h3>{exp.name}</h3>{exp.role&&<b>{exp.role}</b>}</div>{dateRange(exp.start,exp.end)&&<time>{dateRange(exp.start,exp.end)}</time>}{exp.detail&&<p>{exp.detail}</p>}</div>)}</section>}
      </div>
    </div>
    {!hasContent&&<div className="resume-empty-guide"><b>这是一张空白简历</b><p>从左侧填写信息，只有真实内容会进入打印版。</p></div>}
  </article>;
}

function InterviewWorkspace({ draft, setDraft, records, setRecords, applications, notify }: { draft:InterviewDraft; setDraft:(value:InterviewDraft)=>void; records:InterviewRecord[]; setRecords:(value:InterviewRecord[])=>void; applications:Application[]; notify:(message:string)=>void }) {
  const [stage,setStage] = useState<"capture"|"review"|"actions">("capture");
  const [activeId,setActiveId] = useState("");
  const active = records.find((item)=>item.id===activeId) ?? null;
  const source: InterviewDraft = active ?? draft;
  const hypotheses = interviewHypotheses(source);
  const save = (event:FormEvent) => {
    event.preventDefault();
    if(!draft.question.trim() || !draft.answer.trim()) return notify("请填写原问题和回答要点");
    const record:InterviewRecord={...draft,id:nextLocalId("interview"),createdAt:new Date().toISOString(),actions:interviewActions(draft)};
    setRecords([record,...records]);
    setActiveId(record.id);
    setStage("review");
    notify("面试事实与改进行动已保存");
  };
    const chooseApplication=(id:string)=>{const item=applications.find((application)=>application.id===id);setDraft({...draft,applicationId:id,company:item?.company??"",role:item?.title??""});};
  const newRecord=()=>{setDraft(emptyInterviewDraft);setActiveId("");setStage("capture");};
  const toggleAction=(actionId:string,done:boolean)=>{if(!active)return;setRecords(records.map((record)=>record.id===active.id?{...record,actions:record.actions.map((action)=>action.id===actionId?{...action,done}:action)}:record));};
  return <section className="page interview-page"><div className="page-title compact"><div><span className="kicker">INTERVIEW ITERATION</span><h1>面试迭代</h1><p>只基于你记录的事实生成改进假设，并保留每一次复盘历史。</p></div><div className="interview-stages"><button className={stage==="capture"?"active":""} onClick={()=>setStage("capture")}>1 事实</button><button disabled={!active} className={stage==="review"?"active":""} onClick={()=>setStage("review")}>2 假设</button><button disabled={!active} className={stage==="actions"?"active":""} onClick={()=>setStage("actions")}>3 行动</button></div></div>
    {records.length>0&&<div className="interview-history"><div><b>历史复盘</b><span>{records.length} 次真实记录</span></div>{records.slice(0,6).map((record)=><button key={record.id} className={record.id===activeId?"active":""} onClick={()=>{setActiveId(record.id);setStage("review");}}><b>{record.company||"未填写公司"} · {record.role}</b><span>{new Date(record.createdAt).toLocaleDateString("zh-CN")} · {record.actions.filter((item)=>item.done).length}/{record.actions.length} 行动</span></button>)}<button className="new-review" onClick={newRecord}>＋ 新建复盘</button></div>}
    {stage === "capture" && <form className="interview-form" onSubmit={save}><div className="interview-context"><label>关联面试<select value={draft.applicationId} onChange={(e)=>chooseApplication(e.target.value)}><option value="">不关联投递</option>{applications.map((item)=><option key={item.id} value={item.id}>{item.company} · {item.title}</option>)}</select></label><Field label="公司" value={draft.company} onChange={(value)=>setDraft({...draft,company:value})}/><Field label="岗位" value={draft.role} onChange={(value)=>setDraft({...draft,role:value})}/></div><Field label="面试官原问题" value={draft.question} multiline onChange={(value)=>setDraft({...draft,question:value})}/><Field label="你的回答要点" value={draft.answer} multiline onChange={(value)=>setDraft({...draft,answer:value})}/><Field label="后续追问" value={draft.followUp} multiline onChange={(value)=>setDraft({...draft,followUp:value})}/><Field label="最不确定的地方" value={draft.uncertain} multiline onChange={(value)=>setDraft({...draft,uncertain:value})}/><div className="form-end"><span>不需要录音；不猜测面试官态度。</span><button className="primary-action">保存事实并生成假设 →</button></div></form>}
    {stage === "review" && active && <div className="review-layout"><section><span className="fact-chip">你的事实</span><article><b>原问题</b><p>{active.question}</p></article><article><b>你的回答</b><p>{active.answer}</p></article><article><b>后续追问</b><p>{active.followUp||"没有记录"}</p></article></section><section><span className="hypothesis-chip">改进假设 · 不是招聘方反馈</span>{hypotheses.map((item)=><article key={item.title}><b>{item.title}</b><p>{item.detail}</p></article>)}<div className="unknown-card"><b>系统不知道</b><p>真实淘汰原因、其他候选人表现、岗位变化与面试官主观判断。</p></div><button className="primary-action" onClick={()=>setStage("actions")}>确认边界，查看行动 →</button></section></div>}
    {stage === "actions" && active && <div className="interview-actions"><div><span className="kicker">ONLY THREE ACTIONS</span><h2>下一场前，只改三件事。</h2><p>行动来自本次回答中缺失的结构、证据和用户场景信号。</p></div>{active.actions.map((action,index)=><label key={action.id} className={action.done?"done":""}><input type="checkbox" checked={action.done} onChange={(e)=>toggleAction(action.id,e.target.checked)}/><span>0{index+1}</span><p>{action.text}</p><em>{action.done?"已完成":"待完成"}</em></label>)}<button className="primary-action" onClick={()=>notify(`已完成 ${active.actions.filter((item)=>item.done).length}/${active.actions.length} 项行动`)}>确认本次进度</button></div>}
  </section>;
}

function ApplicationDrawer({ item, versions, onClose, onUpdate, onDelete, onInterview }: { item:Application; versions:ResumeVersion[]; onClose:()=>void; onUpdate:(patch:Partial<Application>)=>void; onDelete:()=>void; onInterview:()=>void }) {
  useEscapeDismiss(onClose);
  const changeVersion=(id:string)=>{const version=versions.find((candidate)=>candidate.id===id);onUpdate({resumeVersionId:id,resumeVersion:version?.name??"未关联简历版本"});};
  const safeUrl=normalizeExternalUrl(item.sourceUrl);
  return <div className="drawer-backdrop" onMouseDown={onClose}><aside className="drawer" role="dialog" aria-modal="true" aria-label="投递详情" onMouseDown={(e)=>e.stopPropagation()}><button className="drawer-close" aria-label="关闭" onClick={onClose}>×</button><span className="kicker">APPLICATION DETAIL</span><div className="drawer-title"><i>{item.company.slice(0,1)}</i><div><h2>{item.company}</h2><p>{item.title} · {item.city}</p></div></div><label>当前状态<select value={item.status} onChange={(e)=>onUpdate({status:e.target.value as ApplicationStatus,appliedAt:["已投递","笔试","面试","Offer"].includes(e.target.value)&&!item.appliedAt?new Date().toISOString().slice(0,10):item.appliedAt})}>{["已收藏","待投递","已投递","笔试","面试","Offer","不合适"].map((status)=><option key={status}>{status}</option>)}</select></label><div className="field-grid two"><label>投递日期<input type="date" value={item.appliedAt} onChange={(e)=>onUpdate({appliedAt:e.target.value})}/></label><label>下一步日期<input type="date" value={item.nextAt} onChange={(e)=>onUpdate({nextAt:e.target.value})}/></label></div><label>关联简历快照<select value={item.resumeVersionId} onChange={(e)=>changeVersion(e.target.value)}><option value="">未关联简历版本</option>{versions.map((version)=><option key={version.id} value={version.id}>{version.name} · {new Date(version.createdAt).toLocaleDateString("zh-CN")}</option>)}</select></label><label>跟进备注<textarea rows={7} value={item.notes} onChange={(e)=>onUpdate({notes:e.target.value})}/></label>{item.jobSnapshot&&<section className="job-snapshot"><b>收藏时的职位证据</b><p>{item.jobSnapshot.qualificationSummary||"资格信息需在来源页核验"}</p><small>发布：{item.jobSnapshot.posted} · 数据核验：{item.jobSnapshot.lastCheckedAt?new Date(item.jobSnapshot.lastCheckedAt).toLocaleString("zh-CN"):"未记录"}</small></section>}<section className="status-history"><b>状态轨迹</b>{[...item.history].reverse().map((event)=><div key={event.id}><span>{event.status}</span><p>{event.note}</p><time>{new Date(event.at).toLocaleString("zh-CN")}</time></div>)}</section><div className="drawer-actions"><button disabled={!safeUrl} onClick={()=>safeUrl&&window.open(safeUrl,"_blank","noopener,noreferrer")}>打开招聘页 ↗</button><button onClick={onInterview}>开始面试复盘</button></div><button className="delete-record" onClick={onDelete}>删除这条记录</button></aside></div>;
}

function AddApplicationModal({ onClose, onSubmit, resumeVersion }: { onClose:()=>void; onSubmit:(item:Application)=>void; resumeVersion?:ResumeVersion }) {
  useEscapeDismiss(onClose);
  const [data,setData] = useState({company:"",title:"",city:"北京",sourceUrl:"",nextAt:"",notes:""});
  const [error,setError]=useState("");
  const submit=(event:FormEvent)=>{event.preventDefault();if(!data.company.trim()||!data.title.trim()){setError("请填写公司和岗位");return;}const safeUrl=data.sourceUrl.trim()?normalizeExternalUrl(data.sourceUrl):"";if(data.sourceUrl.trim()&&!safeUrl){setError("招聘页链接必须是 http 或 https 地址");return;}setError("");onSubmit({id:nextLocalId("manual"),jobId:"",...data,sourceUrl:safeUrl,status:"待投递",appliedAt:"",resumeVersion:resumeVersion?.name??"未关联简历版本",resumeVersionId:resumeVersion?.id??"",history:[{id:nextLocalId("event"),status:"待投递",at:new Date().toISOString(),note:"手动添加岗位"}]});};
  return <div className="modal-backdrop" onMouseDown={onClose}><form className="add-modal" role="dialog" aria-modal="true" aria-label="添加投递" onMouseDown={(e)=>e.stopPropagation()} onSubmit={submit}><button type="button" className="drawer-close" aria-label="关闭" onClick={onClose}>×</button><span className="kicker">ADD APPLICATION</span><h2>手动添加岗位</h2><div className="field-grid two"><Field label="公司" value={data.company} onChange={(value)=>setData({...data,company:value})}/><Field label="岗位" value={data.title} onChange={(value)=>setData({...data,title:value})}/><Field label="城市" value={data.city} onChange={(value)=>setData({...data,city:value})}/><Field label="下一步日期" value={data.nextAt} onChange={(value)=>setData({...data,nextAt:value})}/></div><Field label="招聘页链接" value={data.sourceUrl} onChange={(value)=>setData({...data,sourceUrl:value})}/><Field label="备注" value={data.notes} multiline onChange={(value)=>setData({...data,notes:value})}/>{error&&<p className="form-error" role="alert">{error}</p>}<p className="modal-note">默认关联：{resumeVersion?.name??"暂无已保存简历快照"}</p><button className="primary-action">加入投递看板</button></form></div>;
}

function ApplyConfirmationModal({ item, versions, onClose, onConfirm }: { item:Application; versions:ResumeVersion[]; onClose:()=>void; onConfirm:(resumeVersionId:string,nextAt:string)=>void }) {
  useEscapeDismiss(onClose);
  const [resumeVersionId,setResumeVersionId]=useState(item.resumeVersionId || versions[0]?.id || "external");
  const [nextAt,setNextAt]=useState(()=>new Date(Date.now()+7*86400000).toISOString().slice(0,10));
  return <div className="modal-backdrop" onMouseDown={onClose}><form className="add-modal apply-confirm" role="dialog" aria-modal="true" aria-label="确认投递结果" onMouseDown={(e)=>e.stopPropagation()} onSubmit={(event)=>{event.preventDefault();onConfirm(resumeVersionId==="external"?"":resumeVersionId,nextAt);}}><button type="button" className="drawer-close" aria-label="关闭" onClick={onClose}>×</button><span className="kicker">CLOSE THE LOOP</span><h2>你完成投递了吗？</h2><p className="modal-intro">{item.company} · {item.title}</p><label>实际使用的简历<select value={resumeVersionId} onChange={(event)=>setResumeVersionId(event.target.value)}><option value="external">外部简历（不在此处留快照）</option>{versions.map((version)=><option key={version.id} value={version.id}>{version.name}</option>)}</select></label><label>下一步跟进日期<input type="date" required value={nextAt} onChange={(event)=>setNextAt(event.target.value)}/></label><p className="modal-note">确认后会保存投递日期、简历关联和状态轨迹；没有完成可先关闭，岗位仍保留在“待投递”。</p><button className="primary-action">已完成，记录这次投递</button><button type="button" className="quiet-action full" onClick={onClose}>暂未完成</button></form></div>;
}

function ProfileOnboarding({ current, onClose, onSave }: { current:StudentProfile; onClose:()=>void; onSave:(value:StudentProfile)=>void }) {
  useEscapeDismiss(onClose);
  const [draft,setDraft]=useState(current);
  const [error,setError]=useState("");
  const submit=(event:FormEvent)=>{event.preventDefault();if(!profileReady(draft)){setError("请填写四位毕业年份、目标方向和目标城市");return;}onSave(draft);};
  return <div className="modal-backdrop onboarding-backdrop" onMouseDown={onClose}><form className="onboarding-modal" role="dialog" aria-modal="true" aria-label="建立求职画像" onMouseDown={(event)=>event.stopPropagation()} onSubmit={submit}><button type="button" className="drawer-close" aria-label="稍后填写" onClick={onClose}>×</button><span className="kicker">FIRST DECISION</span><h2>先告诉我们你要找什么。</h2><p>画像只保存在当前浏览器，用来校验资格和解释排序；没有填写完整前，系统不会替你排除岗位。</p><div className="onboarding-grid"><label>求职阶段<select value={draft.stage} onChange={(event)=>setDraft({...draft,stage:event.target.value as StudentProfile["stage"]})}>{["秋招","校招","实习","普通求职"].map((item)=><option key={item}>{item}</option>)}</select></label><label>毕业年份<input inputMode="numeric" maxLength={4} placeholder="如 2027" value={draft.graduationYear} onChange={(event)=>setDraft({...draft,graduationYear:event.target.value})}/></label><label>最高学历<select value={draft.highestDegree} onChange={(event)=>setDraft({...draft,highestDegree:event.target.value as StudentProfile["highestDegree"]})}>{["专科","本科","硕士","博士"].map((item)=><option key={item}>{item}</option>)}</select></label><label>可连续实习（月）<input type="number" min="0" placeholder="如 3" value={draft.internshipMonths} onChange={(event)=>setDraft({...draft,internshipMonths:event.target.value})}/></label><label className="wide">目标方向<input placeholder="如 产品经理、数据产品、项目管理" value={draft.targetRoles} onChange={(event)=>setDraft({...draft,targetRoles:event.target.value})}/></label><label className="wide">目标城市<input placeholder="如 北京、上海、杭州" value={draft.targetCities} onChange={(event)=>setDraft({...draft,targetCities:event.target.value})}/></label><label className="wide">能力关键词（可选）<input placeholder="如 用户研究、SQL、工业软件" value={draft.strengths} onChange={(event)=>setDraft({...draft,strengths:event.target.value})}/></label></div>{error&&<p className="form-error" role="alert">{error}</p>}<div className="onboarding-actions"><button type="button" className="quiet-action" onClick={onClose}>先浏览岗位</button><button className="primary-action">保存画像并开始匹配</button></div></form></div>;
}

function ImportBackupModal({ backup, onClose, onMerge, onReplace }: { backup:WorkspaceBackup; onClose:()=>void; onMerge:()=>void; onReplace:()=>void }) {
  useEscapeDismiss(onClose);
  return <div className="modal-backdrop" onMouseDown={onClose}><section className="add-modal import-modal" role="dialog" aria-modal="true" aria-label="恢复工作区备份" onMouseDown={(event)=>event.stopPropagation()}><button type="button" className="drawer-close" aria-label="关闭" onClick={onClose}>×</button><span className="kicker">SAFE RESTORE</span><h2>备份已通过安全校验</h2><p className="modal-intro">保存于 {new Date(backup.savedAt).toLocaleString("zh-CN")} · schema v{backup.schemaVersion}</p><div className="import-summary"><span><b>{backup.applications.length}</b> 条投递</span><span><b>{backup.resumeVersions.length}</b> 个简历版本</span><span><b>{backup.interviews.length}</b> 次面试复盘</span></div><p className="modal-note">“合并”会按记录 ID 去重，并保留当前和备份双方的数据；“完整恢复”会用备份替换当前工作区。</p><div className="import-actions"><button className="quiet-action" onClick={onMerge}>与当前数据合并</button><button className="primary-action" onClick={()=>{if(window.confirm("完整恢复会替换当前工作区。已确认需要继续吗？"))onReplace();}}>完整恢复</button></div></section></div>;
}
