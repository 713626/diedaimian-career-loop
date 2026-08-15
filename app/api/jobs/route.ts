import {
  extractGraduationYears,
  extractJsonArray,
  inferMinimumDegree,
  isDomesticLocation,
  normalizeDate,
  parseExperienceYears,
  parseInternshipMonths,
  stripHtml,
  type DegreeCode,
} from "../../lib/job-source-utils";
import { decodeSnapshot, encodeSnapshot } from "../../lib/snapshot-codec";
import { ensureSchema, getD1 } from "../../../db";

export const dynamic = "force-dynamic";

type RecruitmentType = "campus" | "internship" | "social";

type AggregatedJob = {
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

type PortalEntry = Omit<AggregatedJob, "recruitmentType" | "graduationYears" | "minDegree" | "minExperienceYears" | "minInternshipMonths" | "qualificationSummary" | "availability" | "lastCheckedAt"> & { match: number; reason: string };
export type SourceResult = {
  name: string;
  ok: boolean;
  count: number;
  error?: string;
  stale?: boolean;
  truncated?: boolean;
  attemptedAt?: string;
  lastSuccessfulAt?: string | null;
  dataAsOf?: string | null;
};
type SourcePayload = { jobs: AggregatedJob[]; total: number; truncated: boolean };
type Snapshot = { jobs: AggregatedJob[]; sources: SourceResult[]; generatedAt: string; dataAsOf?: string };

export function isHealthySource(source: Pick<SourceResult, "ok" | "stale">) {
  return source.ok === true && source.stale !== true;
}

export function normalizeSourceResult(source: SourceResult, legacyGeneratedAt: string): SourceResult {
  const successfulAt = source.lastSuccessfulAt
    ?? source.dataAsOf
    ?? ((source.ok || source.stale) ? legacyGeneratedAt : null);
  return {
    ...source,
    ok: isHealthySource(source),
    attemptedAt: source.attemptedAt ?? legacyGeneratedAt,
    lastSuccessfulAt: successfulAt,
    dataAsOf: source.dataAsOf ?? successfulAt,
  };
}

type TencentPost = {
  PostId: string;
  RecruitPostName: string;
  CountryName?: string;
  LocationName?: string;
  CategoryName?: string;
  Responsibility?: string;
  LastUpdateTime?: string;
  RequireWorkYearsName?: string;
  IsValid?: boolean;
};

type TencentResponse = {
  Code: number;
  Data?: { Count: number; Posts: TencentPost[] };
};

type BaiduPost = {
  name: string;
  postId: string;
  postType?: string;
  publishDate?: string;
  updateDate?: string;
  serviceCondition?: string;
  workContent?: string;
  workPlace?: string;
  projectType?: string;
  projectTypeCode?: string;
};

type BaiduListResponse = {
  status: string;
  message?: string;
  data?: { total: string; list: BaiduPost[]; pages: number; pageNum: number; pageSize: number };
};

type MokaJob = {
  id: string;
  title: string;
  status?: string;
  description?: string;
  commitment?: string;
  education?: string;
  minExperience?: number | string | null;
  publishedAt?: string;
  updatedAt?: string;
  locations?: Array<{ province?: string; city?: string; country?: string; address?: string }>;
  department?: { name?: string };
  zhineng?: { name?: string };
  hireMode?: string | number;
};

type MokaResponse = { jobs?: MokaJob[]; data?: MokaJob[]; total?: number; count?: number } | MokaJob[];

const PRODUCT_PATTERN = /产品|产品经理|产品运营|项目经理|项目管理|program manager|project manager|business analyst|业务分析|策略|商业分析/i;
const EARLY_CAREER_PATTERN = /校园|校招|应届|毕业生|管培|实习|初级|一年以下|无经验|不限经验|graduate|intern|entry level/i;
const portalEntries: PortalEntry[] = [
  { id:"portal-ncss", company:"国家大学生就业服务平台", title:"全国校招与实习岗位入口", city:"全国", type:"校招 / 实习", tags:["国央企","校招","官方入口"], source:"国家大学生就业服务平台", sourceUrl:"https://www.ncss.cn/student/jobs/index.html", posted:"实时更新", deadline:"职位页为准", match:75, reason:"教育部面向高校毕业生的公共就业入口，适合补充跨行业和各地区岗位。", verified:true },
  { id:"portal-cnpc", company:"中国石油", title:"校园招聘与数字化岗位入口", city:"全国", type:"校招", tags:["国央企","能源","数字化","官方入口"], source:"中国石油高校毕业生招聘平台", sourceUrl:"https://zhaopin.cnpc.com.cn/", posted:"招聘季更新", deadline:"官网为准", match:82, reason:"能源行业背景相关，可重点检索数字化、信息技术、规划与项目管理岗位。", verified:true },
  { id:"portal-sinopec", company:"中国石化", title:"毕业生招聘与实习入口", city:"全国", type:"校招 / 实习", tags:["国央企","能源","校招","官方入口"], source:"中国石化人才招聘", sourceUrl:"https://job.sinopec.com/", posted:"招聘季更新", deadline:"官网为准", match:80, reason:"能源行业岗位覆盖面广，需按专业、学历和生源地逐条核验资格。", verified:true },
  { id:"portal-sgcc", company:"国家电网", title:"高校毕业生招聘入口", city:"全国", type:"校招", tags:["国央企","能源","数字化","官方入口"], source:"国家电网招聘平台", sourceUrl:"https://zhaopin.sgcc.com.cn/", posted:"批次更新", deadline:"官网为准", match:79, reason:"适合检索电力数字化、数据分析、信息通信和综合管理方向。", verified:true },
  { id:"portal-cmcc", company:"中国移动", title:"校园招聘与实习岗位入口", city:"全国", type:"校招 / 实习", tags:["国央企","产品","技术","官方入口"], source:"中国移动招聘", sourceUrl:"https://job.10086.cn/", posted:"持续更新", deadline:"官网为准", match:78, reason:"各省公司和专业公司分别发布岗位，适合检索产品、数据、云计算与项目方向。", verified:true },
  { id:"portal-huawei", company:"华为", title:"应届生与实习生职位入口", city:"国内多城市", type:"校招 / 实习", tags:["技术","产品","AI","官方入口"], source:"华为招聘官网", sourceUrl:"https://career.huawei.com/cn/campus-recruitment", posted:"持续更新", deadline:"官网为准", match:83, reason:"岗位覆盖研发、产品、销售与职能；必须按毕业时间和岗位类别核验。", verified:true },
  { id:"portal-alibaba", company:"阿里巴巴", title:"校园招聘职位入口", city:"国内多城市", type:"校招", tags:["产品","技术","运营","官方入口"], source:"阿里巴巴校园招聘", sourceUrl:"https://campus-talent.alibaba.com/campus/position", posted:"招聘季更新", deadline:"官网为准", match:81, reason:"适合按业务线检索产品、技术、数据和运营方向，并为不同业务制作简历版本。", verified:true },
  { id:"portal-bytedance", company:"字节跳动", title:"校园招聘与实习职位入口", city:"国内多城市", type:"校招 / 实习", tags:["产品","AI","运营","官方入口"], source:"字节跳动校园招聘", sourceUrl:"https://jobs.bytedance.com/campus/position", posted:"持续更新", deadline:"官网为准", match:81, reason:"产品、策略、运营与技术岗位较多，需重点核验毕业批次和城市。", verified:true },
  { id:"portal-meituan", company:"美团", title:"校园招聘职位入口", city:"国内多城市", type:"校招 / 实习", tags:["产品","数据分析","运营","官方入口"], source:"美团招聘官网", sourceUrl:"https://zhaopin.meituan.com/web/campus", posted:"招聘季更新", deadline:"官网为准", match:80, reason:"本地生活场景适合产品、数据与运营方向，需在官网选择当前招聘项目。", verified:true },
  { id:"portal-jd", company:"京东", title:"校园招聘与实习生入口", city:"国内多城市", type:"校招 / 实习", tags:["产品","供应链","技术","官方入口"], source:"京东招聘官网", sourceUrl:"https://zhaopin.jd.com/home", posted:"持续更新", deadline:"官网为准", match:79, reason:"供应链、零售、物流和技术业务线较全，适合检索产品与项目岗位。", verified:true },
  { id:"portal-xiaomi", company:"小米", title:"校园招聘与实习生入口", city:"国内多城市", type:"校招 / 实习", tags:["产品","技术","运营","官方入口"], source:"小米招聘官网", sourceUrl:"https://hr.xiaomi.com/website/campus.html", posted:"持续更新", deadline:"官网为准", match:79, reason:"岗位覆盖产品、研发、运营和供应链，需核验当届毕业时间。", verified:true },
  { id:"portal-dji", company:"大疆", title:"拓疆者校招与实习入口", city:"深圳 / 上海 / 西安等", type:"校招 / 实习", tags:["硬件产品","技术","项目管理","官方入口"], source:"大疆招聘官网", sourceUrl:"https://careers.dji.com/zh-CN/campus", posted:"持续更新", deadline:"招满即止", match:82, reason:"复杂软硬件产品与工程项目相关，适合突出科研计算和跨团队协同能力。", verified:true },
  { id:"portal-oppo", company:"OPPO", title:"校园招聘与实习职位入口", city:"国内多城市", type:"校招 / 实习", tags:["产品","技术","用户研究","官方入口"], source:"OPPO 招聘官网", sourceUrl:"https://careers.oppo.com/", posted:"招聘季更新", deadline:"官网为准", match:77, reason:"消费电子和软件生态岗位较全，可按产品、用户研究和研发方向检索。", verified:true },
  { id:"portal-vivo", company:"vivo", title:"校园招聘职位入口", city:"国内多城市", type:"校招 / 实习", tags:["产品","技术","运营","官方入口"], source:"vivo 招聘官网", sourceUrl:"https://hr.vivo.com/", posted:"招聘季更新", deadline:"官网为准", match:76, reason:"适合检索终端产品、软件、AI 和运营岗位。", verified:true },
  { id:"portal-nio", company:"蔚来", title:"校园招聘与实习职位入口", city:"国内多城市", type:"校招 / 实习", tags:["汽车","产品","数据分析","官方入口"], source:"蔚来招聘官网", sourceUrl:"https://www.nio.cn/careers", posted:"持续更新", deadline:"官网为准", match:78, reason:"智能汽车和数字化服务场景适合技术产品、数据与项目方向。", verified:true },
  { id:"portal-byd", company:"比亚迪", title:"校园招聘职位入口", city:"全国", type:"校招", tags:["汽车","能源","技术","官方入口"], source:"比亚迪招聘官网", sourceUrl:"https://job.byd.com/", posted:"招聘季更新", deadline:"官网为准", match:78, reason:"新能源与制造业务覆盖面广，适合检索技术、数字化和项目岗位。", verified:true },
  { id:"portal-catl", company:"宁德时代", title:"校园招聘职位入口", city:"国内多城市", type:"校招 / 实习", tags:["新能源","技术","项目管理","官方入口"], source:"宁德时代招聘官网", sourceUrl:"https://talent.catl.com/", posted:"招聘季更新", deadline:"官网为准", match:80, reason:"新能源和智能制造相关，适合发挥数学、仿真与工程计算背景。", verified:true },
  { id:"portal-zte", company:"中兴通讯", title:"校园招聘与实习职位入口", city:"国内多城市", type:"校招 / 实习", tags:["通信","技术","产品","官方入口"], source:"中兴通讯招聘官网", sourceUrl:"https://job.zte.com.cn/", posted:"持续更新", deadline:"官网为准", match:77, reason:"通信、云计算和终端业务岗位丰富，适合技术产品与项目方向。", verified:true },
  { id:"portal-kuaishou", company:"快手", title:"校园招聘与实习职位入口", city:"国内多城市", type:"校招 / 实习", tags:["产品","AI","运营","官方入口"], source:"快手招聘官网", sourceUrl:"https://zhaopin.kuaishou.cn/", posted:"持续更新", deadline:"官网为准", match:76, reason:"内容、商业化和 AI 方向较多，需重点补充用户与增长证据。", verified:true },
  { id:"portal-netease", company:"网易", title:"校园招聘与实习职位入口", city:"国内多城市", type:"校招 / 实习", tags:["产品","技术","运营","官方入口"], source:"网易招聘官网", sourceUrl:"https://hr.163.com/", posted:"持续更新", deadline:"官网为准", match:76, reason:"覆盖游戏、内容与互联网产品，可按兴趣和业务线进一步筛选。", verified:true },
  { id:"portal-bilibili", company:"哔哩哔哩", title:"校园招聘与实习职位入口", city:"国内多城市", type:"校招 / 实习", tags:["产品","内容","运营","官方入口"], source:"哔哩哔哩招聘官网", sourceUrl:"https://jobs.bilibili.com/", posted:"持续更新", deadline:"官网为准", match:75, reason:"内容社区场景强调用户理解、数据分析和跨团队推进。", verified:true },
  { id:"portal-xhs", company:"小红书", title:"校园招聘与实习职位入口", city:"国内多城市", type:"校招 / 实习", tags:["产品","内容","运营","官方入口"], source:"小红书招聘官网", sourceUrl:"https://job.xiaohongshu.com/", posted:"持续更新", deadline:"官网为准", match:75, reason:"社区、搜索和商业化岗位适合产品与策略方向，需补充 C 端用户证据。", verified:true },
];

function inferTags(title: string, body = "", category = "") {
  const roleText = `${title} ${category}`;
  const text = `${roleText} ${body}`;
  const tags: string[] = [];
  if (PRODUCT_PATTERN.test(roleText)) tags.push("产品");
  if (/人工智能|大模型|机器学习|算法|AIGC|\bai\b/i.test(text)) tags.push("AI");
  if (/数据|分析|商业分析|BI|统计/i.test(text)) tags.push("数据分析");
  if (/能源|油气|石油|天然气|电力|新能源|仿真|科学计算|高性能计算/i.test(text)) tags.push("能源 / 科研");
  if (/开发|研发|工程师|技术|计算机|软件|硬件|测试/i.test(roleText)) tags.push("技术");
  if (/运营|市场|增长|内容|销售/i.test(roleText)) tags.push("运营");
  if (EARLY_CAREER_PATTERN.test(roleText)) tags.push(/实习/i.test(roleText) ? "实习" : "校招 / 初级");
  const normalized = [...new Set(tags)];
  return normalized.length ? normalized.slice(0, 4) : [category || "综合岗位"];
}

async function fetchJson<T>(url: string, timeoutMs = 18000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      headers: { accept: "application/json", "user-agent": "CareerLoop/2.0 (+public China job aggregation)" },
      signal: controller.signal,
      cache: "no-store",
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json() as T;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchBaiduBootstrap(url: string, timeoutMs = 18000): Promise<{ html: string; cookie: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      headers: { accept: "text/html,application/xhtml+xml", "user-agent": "Mozilla/5.0 CareerLoop/2.0" },
      signal: controller.signal,
      cache: "no-store",
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const cookieHeaders = response.headers as Headers & { getSetCookie?: () => string[] };
    const rawCookies = cookieHeaders.getSetCookie?.() ?? (response.headers.get("set-cookie")?.split(/,(?=[^;,]+=)/) ?? []);
    const cookie = rawCookies.map((value) => value.split(";", 1)[0]).filter(Boolean).join("; ");
    return { html: await response.text(), cookie };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchBaiduPage(listUrl: string, cookie: string, recruitmentKind: "GRADUATE" | "INTERN", projectType: string, page: number): Promise<BaiduListResponse> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 18000);
  const body = new URLSearchParams({
    recruitType: recruitmentKind,
    pageSize: "20",
    keyWord: "",
    curPage: String(page),
    projectType,
  });
  try {
    const response = await fetch("https://talent.baidu.com/httservice/getPostListNew", {
      method: "POST",
      headers: {
        accept: "application/json, text/plain, */*",
        "content-type": "application/x-www-form-urlencoded;charset=utf-8",
        "user-agent": "Mozilla/5.0 CareerLoop/2.0",
        "x-requested-with": "XMLHttpRequest",
        origin: "https://talent.baidu.com",
        referer: listUrl,
        cookie,
      },
      body: body.toString(),
      signal: controller.signal,
      cache: "no-store",
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const result = await response.json() as BaiduListResponse;
    if (result.status !== "ok" || !result.data) throw new Error(result.message || `API ${result.status}`);
    return result;
  } finally {
    clearTimeout(timer);
  }
}

function qualificationSummary(job: Pick<AggregatedJob, "graduationYears" | "minDegree" | "minExperienceYears" | "minInternshipMonths">) {
  const degreeName: Record<DegreeCode, string> = { unknown: "学历待核验", associate: "专科及以上", bachelor: "本科及以上", master: "硕士及以上", doctor: "博士" };
  return [
    job.graduationYears.length ? `${job.graduationYears.join("/")}届` : "毕业年份待核验",
    degreeName[job.minDegree],
    typeof job.minExperienceYears === "number" && job.minExperienceYears > 0 ? `${job.minExperienceYears}年以上经验` : "",
    job.minInternshipMonths ? `至少实习${job.minInternshipMonths}个月` : "",
  ].filter(Boolean).join(" · ");
}

async function getBaidu(listUrl: string, recruitmentKind: "GRADUATE" | "INTERN"): Promise<SourcePayload> {
  const { html, cookie } = await fetchBaiduBootstrap(listUrl);
  const bootstrapPosts = extractJsonArray<BaiduPost>(html, "listDetailData");
  let posts = bootstrapPosts;
  let total = bootstrapPosts.length;
  let truncated = false;
  try {
    const projectType = recruitmentKind === "GRADUATE" ? "1" : "";
    const first = await fetchBaiduPage(listUrl, cookie, recruitmentKind, projectType, 1);
    total = Number(first.data?.total ?? first.data?.list.length ?? 0);
    const availablePages = Math.max(1, first.data?.pages ?? 1);
    const pages = Math.min(50, availablePages);
    truncated = pages < availablePages;
    const collected = [...(first.data?.list ?? bootstrapPosts)];
    for (let index = 2; index <= pages; index += 5) {
      const batch = Array.from({ length: Math.min(5, pages - index + 1) }, (_, offset) => index + offset);
      const results = await Promise.all(batch.map((page) => fetchBaiduPage(listUrl, cookie, recruitmentKind, projectType, page)));
      collected.push(...results.flatMap((result) => result.data?.list ?? []));
    }
    posts = collected;
  } catch {
    posts = bootstrapPosts;
  }
  const checkedAt = new Date().toISOString();
  const jobs = posts
    .filter((post) => post.postId && post.name && isDomesticLocation(post.workPlace))
    .map((post) => {
      const body = stripHtml(`${post.workContent ?? ""} ${post.serviceCondition ?? ""}`);
      const type = recruitmentKind === "INTERN" ? "实习" : "校招";
      const recruitmentType: RecruitmentType = recruitmentKind === "INTERN" ? "internship" : "campus";
      const job: AggregatedJob = {
        id: `baidu-${recruitmentKind.toLowerCase()}-${post.postId}`,
        company: "百度",
        title: stripHtml(post.name),
        city: stripHtml(post.workPlace || "国内城市"),
        type,
        tags: inferTags(post.name, body, `${post.postType ?? ""} ${type}`),
        source: `百度招聘官网 · ${type}`,
        sourceUrl: `https://talent.baidu.com/jobs/detail/${recruitmentKind}/${post.postId}`,
        posted: normalizeDate(post.updateDate || post.publishDate),
        deadline: "职位页为准",
        verified: true,
        recruitmentType,
        graduationYears: recruitmentType === "campus" ? (extractGraduationYears(`${post.name} ${body}`).length ? extractGraduationYears(`${post.name} ${body}`) : ["2027"]) : extractGraduationYears(`${post.name} ${body}`),
        minDegree: inferMinimumDegree(body),
        minExperienceYears: recruitmentType === "campus" ? 0 : null,
        minInternshipMonths: recruitmentType === "internship" ? parseInternshipMonths(body) : null,
        qualificationSummary: "",
        availability: "open",
        lastCheckedAt: checkedAt,
      };
      job.qualificationSummary = qualificationSummary(job);
      return job;
    });
  return { jobs, total, truncated };
}

async function getTencentDomestic(): Promise<SourcePayload> {
  const pageSize = 500;
  const makeUrl = (pageIndex: number) => {
    const params = new URLSearchParams({
      timestamp: String(Math.floor(Date.now() / 600000) * 600000),
      countryId: "1",
      pageIndex: String(pageIndex),
      pageSize: String(pageSize),
      language: "zh-cn",
      area: "cn",
    });
    return `https://careers.tencent.com/tencentcareer/api/post/Query?${params.toString()}`;
  };
  const first = await fetchJson<TencentResponse>(makeUrl(1));
  if (first.Code !== 200 || !first.Data) throw new Error(`API ${first.Code}`);
  const availablePages = Math.max(1, Math.ceil(first.Data.Count / pageSize));
  const pageCount = Math.min(10, availablePages);
  const rest = pageCount > 1
    ? await Promise.all(Array.from({ length: pageCount - 1 }, (_, index) => fetchJson<TencentResponse>(makeUrl(index + 2))))
    : [];
  const posts = [first, ...rest].flatMap((response) => response.Data?.Posts ?? []);
  const checkedAt = new Date().toISOString();
  const jobs = posts
    .filter((post) => post.IsValid !== false && post.CountryName === "中国" && isDomesticLocation(`${post.LocationName ?? ""} ${post.RecruitPostName}`))
    .map((post) => {
      const body = stripHtml(post.Responsibility ?? "");
      const experience = post.RequireWorkYearsName ?? "";
      const type = EARLY_CAREER_PATTERN.test(`${post.RecruitPostName} ${body} ${experience}`) ? "初级 / 社招" : "社会招聘";
      const minExperienceYears = parseExperienceYears(experience);
      const job: AggregatedJob = {
        id: `tencent-${post.PostId}`,
        company: "腾讯",
        title: stripHtml(post.RecruitPostName),
        city: stripHtml(post.LocationName || "国内城市"),
        type,
        tags: inferTags(post.RecruitPostName, body, post.CategoryName),
        source: "腾讯招聘官网 · 中国区",
        sourceUrl: `https://careers.tencent.com/jobdesc.html?postId=${encodeURIComponent(post.PostId)}`,
        posted: normalizeDate(post.LastUpdateTime),
        deadline: "职位页为准",
        verified: true,
        recruitmentType: "social",
        graduationYears: [],
        minDegree: inferMinimumDegree(`${body} ${experience}`),
        minExperienceYears,
        minInternshipMonths: null,
        qualificationSummary: "",
        availability: "open",
        lastCheckedAt: checkedAt,
      };
      job.qualificationSummary = qualificationSummary(job);
      return job;
    });
  return { jobs, total: first.Data.Count, truncated: pageCount < availablePages };
}

const mokaSources = [
  { name: "畅游 · 2027校招", company: "搜狐畅游", orgId: "cyou-inc", siteId: "42233" },
  { name: "盛趣游戏 · 2027校招", company: "盛趣游戏", orgId: "shengqu", siteId: "96336" },
  { name: "韶音科技 · 校招实习", company: "韶音科技", orgId: "aftershokzhr", siteId: "36940" },
  { name: "搜狐 · 校招", company: "搜狐", orgId: "sohu", siteId: "5682" },
  { name: "岚图汽车 · 校招", company: "岚图汽车", orgId: "voyah", siteId: "146293" },
  { name: "绿盟科技 · 校招", company: "绿盟科技", orgId: "nsfocus", siteId: "29118" },
] as const;

function unwrapMoka(result: MokaResponse) {
  if (Array.isArray(result)) return { jobs: result, total: result.length };
  const jobs = Array.isArray(result.jobs) ? result.jobs : Array.isArray(result.data) ? result.data : [];
  return { jobs, total: Number(result.total ?? result.count ?? jobs.length) };
}

async function getMoka(source: typeof mokaSources[number]): Promise<SourcePayload> {
  const pageSize = 100;
  const makeUrl = (offset: number) => {
    const params = new URLSearchParams({ mode: "campus", siteId: source.siteId, limit: String(pageSize), offset: String(offset) });
    return `https://api.mokahr.com/api-platform/v1/jobs/${source.orgId}?${params.toString()}`;
  };
  const first = unwrapMoka(await fetchJson<MokaResponse>(makeUrl(0)));
  const availablePages = Math.max(1, Math.ceil(first.total / pageSize));
  const pageCount = Math.min(10, availablePages);
  const rest = pageCount > 1
    ? await Promise.all(Array.from({ length: pageCount - 1 }, (_, index) => fetchJson<MokaResponse>(makeUrl((index + 1) * pageSize)).then(unwrapMoka)))
    : [];
  const checkedAt = new Date().toISOString();
  const posts = [first, ...rest].flatMap((page) => page.jobs);
  const jobs = posts.flatMap((post): AggregatedJob[] => {
    if (!post.id || !post.title || (post.status && post.status !== "open")) return [];
    const domesticLocations = (post.locations ?? []).filter((location) => isDomesticLocation(`${location.country ?? ""} ${location.province ?? ""} ${location.city ?? ""} ${location.address ?? ""}`));
    if ((post.locations?.length ?? 0) > 0 && domesticLocations.length === 0) return [];
    const body = stripHtml(post.description ?? "");
    const locationText = domesticLocations.map((location) => location.city || location.province || location.address).filter(Boolean).join(" / ") || "国内城市";
    const isInternship = /实习/i.test(`${post.title} ${post.commitment ?? ""} ${post.hireMode ?? ""}`);
    const recruitmentType: RecruitmentType = isInternship ? "internship" : "campus";
    const degreeText = `${post.education ?? ""} ${body}`;
    const experienceText = `${post.minExperience ?? ""} ${body}`;
    const minExperienceYears = recruitmentType === "social" ? parseExperienceYears(experienceText) : 0;
    const job: AggregatedJob = {
      id: `moka-${source.orgId}-${post.id}`,
      company: source.company,
      title: stripHtml(post.title),
      city: stripHtml(locationText),
      type: isInternship ? "实习" : "校招",
      tags: inferTags(post.title, body, `${post.department?.name ?? ""} ${post.zhineng?.name ?? ""}`),
      source: `${source.company}招聘官网`,
      sourceUrl: `https://app.mokahr.com/campus_apply/${source.orgId}/${source.siteId}#/job/${post.id}/apply?pure=1`,
      posted: normalizeDate(post.updatedAt || post.publishedAt),
      deadline: "职位页为准",
      verified: true,
      recruitmentType,
      graduationYears: extractGraduationYears(`${post.title} ${body}`),
      minDegree: inferMinimumDegree(degreeText),
      minExperienceYears,
      minInternshipMonths: isInternship ? parseInternshipMonths(body) : null,
      qualificationSummary: "",
      availability: "open",
      lastCheckedAt: checkedAt,
    };
    job.qualificationSummary = qualificationSummary(job);
    return [job];
  });
  return { jobs, total: first.total, truncated: pageCount < availablePages };
}

type SourceTask = { name: string; run: () => Promise<SourcePayload>; owns: (job: AggregatedJob) => boolean };

const sourceTasks: SourceTask[] = [
  { name:"百度 · 2027校招", run:() => getBaidu("https://talent.baidu.com/jobs/list?projectType=1", "GRADUATE"), owns:(job) => job.company === "百度" && job.recruitmentType === "campus" },
  { name:"百度 · 日常实习", run:() => getBaidu("https://talent.baidu.com/jobs/list?recruitType=INTERN", "INTERN"), owns:(job) => job.company === "百度" && job.recruitmentType === "internship" },
  { name:"腾讯 · 中国区社招", run:getTencentDomestic, owns:(job) => job.company === "腾讯" },
  ...mokaSources.map((source): SourceTask => ({ name:source.name, run:() => getMoka(source), owns:(job) => job.company === source.company })),
];

const SNAPSHOT_TTL_MS = 90 * 1000;
const STALE_SOURCE_TTL_MS = 24 * 60 * 60 * 1000;
const FORCE_REFRESH_COOLDOWN_MS = 30 * 1000;
let snapshotCache: { value: Snapshot; at: number } | null = null;
let snapshotPromise: Promise<Snapshot> | null = null;
const sourceCache = new Map<string, { value: SourcePayload; lastSuccessfulAt: string; dataAsOf: string }>();

class AllSourcesFailedError extends Error {
  constructor(public readonly sources: SourceResult[]) {
    super(`All ${sources.length} job sources failed; the previous snapshot remains authoritative`);
    this.name = "AllSourcesFailedError";
  }
}

function payloadDataAsOf(payload: SourcePayload, fallback: string) {
  const timestamps = payload.jobs
    .map((job) => Date.parse(job.lastCheckedAt))
    .filter((value) => Number.isFinite(value));
  return timestamps.length ? new Date(Math.max(...timestamps)).toISOString() : fallback;
}

function sourceFailureMessage(reason: unknown) {
  return reason instanceof Error ? reason.message : "source unavailable";
}

async function refreshSources(fallback: Snapshot | null) {
    const refreshStartedAt = Date.now();
    const settled = await Promise.allSettled(sourceTasks.map((item) => item.run()));
    const statuses: SourceResult[] = [];
    const collected: AggregatedJob[] = [];
    settled.forEach((result, index) => {
      const task = sourceTasks[index];
      const name = task.name;
      const attemptedAt = new Date().toISOString();
      if (result.status === "fulfilled") {
        const dataAsOf = payloadDataAsOf(result.value, attemptedAt);
        sourceCache.set(name, { value: result.value, lastSuccessfulAt: attemptedAt, dataAsOf });
        statuses.push({
          name,
          ok: true,
          count: result.value.jobs.length,
          truncated: result.value.truncated,
          attemptedAt,
          lastSuccessfulAt: attemptedAt,
          dataAsOf,
        });
        collected.push(...result.value.jobs);
        return;
      }
      const stale = sourceCache.get(name);
      const canUseStale = stale && Date.now() - Date.parse(stale.dataAsOf) < STALE_SOURCE_TTL_MS;
      if (canUseStale && stale) {
        statuses.push({
          name,
          ok: false,
          count: stale.value.jobs.length,
          error: sourceFailureMessage(result.reason),
          stale: true,
          truncated: stale.value.truncated,
          attemptedAt,
          lastSuccessfulAt: stale.lastSuccessfulAt,
          dataAsOf: stale.dataAsOf,
        });
        collected.push(...stale.value.jobs);
      } else if (fallback) {
        const previous = fallback.sources.find((source) => source.name === name);
        const fallbackDataAsOf = previous?.dataAsOf ?? previous?.lastSuccessfulAt ?? fallback.dataAsOf ?? fallback.generatedAt;
        const fallbackJobs = fallback.jobs.filter(task.owns);
        const canUseFallback = Number.isFinite(Date.parse(fallbackDataAsOf))
          && Date.now() - Date.parse(fallbackDataAsOf) < STALE_SOURCE_TTL_MS;
        if (canUseFallback) {
          statuses.push({
            name,
            ok: false,
            count: fallbackJobs.length,
            error: sourceFailureMessage(result.reason),
            stale: true,
            truncated: previous?.truncated,
            attemptedAt,
            lastSuccessfulAt: previous?.lastSuccessfulAt ?? fallbackDataAsOf,
            dataAsOf: fallbackDataAsOf,
          });
          collected.push(...fallbackJobs);
        } else {
          statuses.push({ name, ok: false, count: 0, error: sourceFailureMessage(result.reason), attemptedAt, lastSuccessfulAt:null, dataAsOf:null });
        }
      } else {
        statuses.push({ name, ok: false, count: 0, error: sourceFailureMessage(result.reason), attemptedAt, lastSuccessfulAt:null, dataAsOf:null });
      }
      console.error(JSON.stringify({ event:"job_source_failed", source:name, error:sourceFailureMessage(result.reason) }));
    });

    const healthySources = statuses.filter(isHealthySource).length;
    if (healthySources === 0) {
      throw new AllSourcesFailedError(statuses);
    }

    const unique = new Map<string, AggregatedJob>();
    collected.forEach((job) => {
      const key = `${job.company.toLowerCase()}|${job.title.toLowerCase()}|${job.city.toLowerCase()}`;
      if (!unique.has(key)) unique.set(key, job);
    });
    const jobs = [...unique.values()].sort((a, b) =>
      Number(PRODUCT_PATTERN.test(b.title)) - Number(PRODUCT_PATTERN.test(a.title)) ||
      b.posted.localeCompare(a.posted) ||
      a.company.localeCompare(b.company, "zh-CN")
    );
    const generatedAt = new Date().toISOString();
    const sourceDataTimes = statuses
      .filter(isHealthySource)
      .map((source) => Date.parse(source.dataAsOf ?? ""))
      .filter((value) => Number.isFinite(value));
    const value: Snapshot = {
      jobs,
      sources: statuses,
      generatedAt,
      dataAsOf: sourceDataTimes.length ? new Date(Math.max(...sourceDataTimes)).toISOString() : generatedAt,
    };
    snapshotCache = { value, at: Date.now() };
    console.log(JSON.stringify({ event:"job_catalog_refreshed", jobs:jobs.length, healthySources, totalSources:statuses.length, durationMs:Date.now()-refreshStartedAt }));
    return value;
}

function failedRefreshView(fallback: Snapshot | null, error: unknown) {
  if (!fallback) return null;
  if (!(error instanceof AllSourcesFailedError)) return fallback;
  const value = { ...fallback, sources:error.sources };
  snapshotCache = { value, at:Date.now() };
  return value;
}

async function readPersistedSnapshot() {
  const row = await getD1().prepare("SELECT payload, generated_at FROM job_catalog_snapshots WHERE id = ?1")
    .bind("global").first<{ payload: string; generated_at: string }>();
  if (!row?.payload || !row.generated_at) return null;
  const value = await decodeSnapshot<Snapshot>(row.payload);
  if (!Array.isArray(value.jobs) || !Array.isArray(value.sources) || !value.generatedAt) throw new Error("Persisted job snapshot is invalid");
  return {
    ...value,
    dataAsOf: value.dataAsOf ?? value.generatedAt,
    sources: value.sources.map((source) => normalizeSourceResult(source, value.generatedAt)),
  };
}

async function acquireRefreshLease(token: string) {
  const d1 = getD1();
  const now = new Date().toISOString();
  const leaseUntil = new Date(Date.now() + 60_000).toISOString();
  await d1.prepare("INSERT OR IGNORE INTO job_catalog_snapshots (id, payload, generated_at, lease_until, updated_at) VALUES (?1, '', '', '', ?2)")
    .bind("global", now).run();
  await d1.prepare("UPDATE job_catalog_snapshots SET lease_token = ?1, lease_until = ?2, updated_at = ?3 WHERE id = ?4 AND (lease_until = '' OR lease_until < ?3)")
    .bind(token, leaseUntil, now, "global").run();
  const row = await d1.prepare("SELECT lease_token FROM job_catalog_snapshots WHERE id = ?1").bind("global").first<{ lease_token: string | null }>();
  return row?.lease_token === token;
}

async function persistSnapshot(value: Snapshot, token: string) {
  const payload = await encodeSnapshot(value);
  await getD1().prepare("UPDATE job_catalog_snapshots SET payload = ?1, generated_at = ?2, lease_token = NULL, lease_until = '', last_error = NULL, updated_at = ?2 WHERE id = ?3 AND lease_token = ?4")
    .bind(payload, value.generatedAt, "global", token).run();
}

async function releaseRefreshLease(token: string, error: unknown) {
  const message = error instanceof Error ? error.message.slice(0, 500) : "unknown refresh error";
  await getD1().prepare("UPDATE job_catalog_snapshots SET lease_token = NULL, lease_until = '', last_error = ?1, updated_at = ?2 WHERE id = ?3 AND lease_token = ?4")
    .bind(message, new Date().toISOString(), "global", token).run();
}

async function waitForPersistedSnapshot() {
  for (let attempt = 0; attempt < 8; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 500));
    const value = await readPersistedSnapshot();
    if (value) return value;
  }
  return null;
}

async function buildSnapshot(force: boolean) {
  await ensureSchema();
  const now = Date.now();
  if (snapshotCache && !force && now - snapshotCache.at < SNAPSHOT_TTL_MS) return snapshotCache.value;
  if (snapshotPromise) return snapshotPromise;

  snapshotPromise = (async () => {
    let persisted: Snapshot | null = null;
    let d1Available = true;
    try { persisted = await readPersistedSnapshot(); }
    catch (error) {
      d1Available = false;
      console.error(JSON.stringify({ event:"job_snapshot_read_failed", error:error instanceof Error ? error.message : "unknown" }));
    }
    if (persisted) {
      snapshotCache = { value:persisted, at:new Date(persisted.generatedAt).getTime() || Date.now() };
      const age = Date.now() - new Date(persisted.generatedAt).getTime();
      if ((!force && age < SNAPSHOT_TTL_MS) || (force && age < FORCE_REFRESH_COOLDOWN_MS)) return persisted;
    }
    if (!d1Available) {
      try { return await refreshSources(persisted ?? snapshotCache?.value ?? null); }
      catch (error) {
        const fallbackView = failedRefreshView(persisted ?? snapshotCache?.value ?? null, error);
        if (fallbackView) return fallbackView;
        throw error;
      }
    }

    const token = crypto.randomUUID();
    let acquired = false;
    try { acquired = await acquireRefreshLease(token); }
    catch (error) {
      console.error(JSON.stringify({ event:"job_snapshot_lease_failed", error:error instanceof Error ? error.message : "unknown" }));
      try { return await refreshSources(persisted ?? snapshotCache?.value ?? null); }
      catch (refreshError) {
        const fallbackView = failedRefreshView(persisted ?? snapshotCache?.value ?? null, refreshError);
        if (fallbackView) return fallbackView;
        throw refreshError;
      }
    }
    if (!acquired) {
      if (persisted) return persisted;
      const waitingResult = await waitForPersistedSnapshot();
      if (waitingResult) return waitingResult;
      throw new Error("Job catalog refresh is in progress");
    }

    try {
      const refreshed = await refreshSources(persisted);
      await persistSnapshot(refreshed, token);
      return refreshed;
    } catch (error) {
      try { await releaseRefreshLease(token, error); } catch { /* health endpoint will expose an expired lease */ }
      const fallbackView = failedRefreshView(persisted, error);
      if (fallbackView) return fallbackView;
      throw error;
    }
  })().finally(() => { snapshotPromise = null; });
  return snapshotPromise;
}

function matchesCategory(job: AggregatedJob, category: string) {
  if (!category || category === "全部") return true;
  const text = `${job.title} ${job.type} ${job.tags.join(" ")}`;
  if (category === "AI 产品") return /产品/i.test(text) && /AI|人工智能|大模型|算法/i.test(text);
  if (category === "能源") return /能源|油气|石油|电力|仿真|科学计算|高性能计算/i.test(text);
  return text.includes(category);
}

export async function GET(request: Request) {
  const startedAt = Date.now();
  const url = new URL(request.url);
  const query = (url.searchParams.get("q") ?? "").trim().toLowerCase();
  const category = (url.searchParams.get("category") ?? "全部").trim();
  const stage = (url.searchParams.get("stage") ?? "秋招").trim();
  const page = Math.max(1, Number.parseInt(url.searchParams.get("page") ?? "1", 10) || 1);
  const pageSize = Math.min(100, Math.max(10, Number.parseInt(url.searchParams.get("limit") ?? "50", 10) || 50));
  const expectedType: RecruitmentType = stage === "实习" ? "internship" : stage === "普通求职" ? "social" : "campus";
  const snapshot = await buildSnapshot(url.searchParams.get("refresh") === "1");
  const filtered = snapshot.jobs.filter((job) => {
    const text = `${job.company} ${job.title} ${job.city} ${job.tags.join(" ")}`.toLowerCase();
    return job.recruitmentType === expectedType && (!query || text.includes(query)) && matchesCategory(job, category);
  });
  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const start = (safePage - 1) * pageSize;
  const pageJobs = filtered.slice(start, start + pageSize);
  const staleSources = snapshot.sources.filter((item) => item.stale).map((item) => item.name);
  const truncatedSources = snapshot.sources.filter((item) => item.truncated).map((item) => item.name);

  return Response.json({
    jobs: pageJobs,
    portals: portalEntries.map((entry) => ({ id:entry.id, company:entry.company, title:entry.title, city:entry.city, type:entry.type, tags:entry.tags, source:entry.source, sourceUrl:entry.sourceUrl, posted:entry.posted, deadline:entry.deadline, verified:false, availability:"unknown", lastCheckedAt:null, disclaimer:"这是官网入口，不代表具体职位或当前 HC" })),
    sources: snapshot.sources,
    meta: {
      total: filtered.length,
      availableJobs: snapshot.jobs.length,
      portalEntries: portalEntries.length,
      domesticOnly: true,
      healthySources: snapshot.sources.filter(isHealthySource).length,
      totalSources: snapshot.sources.length,
      generatedAt: snapshot.generatedAt,
      dataAsOf: snapshot.dataAsOf ?? snapshot.generatedAt,
      durationMs: Date.now() - startedAt,
      page: safePage,
      pageSize,
      totalPages,
      hasMore: safePage < totalPages,
      staleSources,
      truncatedSources,
      query: query || null,
      stage,
      category,
    },
  }, { headers: { "cache-control": "public, max-age=15, s-maxage=60, stale-while-revalidate=120" } });
}
