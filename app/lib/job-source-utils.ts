export type DegreeCode = "unknown" | "associate" | "bachelor" | "master" | "doctor";

const OVERSEAS_LOCATION_PATTERN = /美国|加拿大|英国|法国|德国|日本|韩国|新加坡|澳大利亚|印度|荷兰|爱尔兰|泰国|越南|印度尼西亚|菲律宾|马来西亚|俄罗斯|巴西|墨西哥|迪拜|阿联酋|海外|全球|United States|Canada|United Kingdom|Singapore|Japan|Korea|Australia|India|Europe/i;

export function stripHtml(value: string) {
  return value
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim();
}

export function isDomesticLocation(value = "") {
  return !OVERSEAS_LOCATION_PATTERN.test(value);
}

export function normalizeDate(value = "") {
  const matched = value.match(/(\d{4})\D+(\d{1,2})\D+(\d{1,2})/);
  if (!matched) return value || "近期更新";
  return `${matched[1]}-${matched[2].padStart(2, "0")}-${matched[3].padStart(2, "0")}`;
}

export function extractGraduationYears(value = "") {
  const years = new Set<string>();
  for (const match of value.matchAll(/(?:20)?(\d{2})\s*届/g)) years.add(`20${match[1]}`);
  for (const match of value.matchAll(/(20\d{2})\s*年(?:度)?(?:应届|毕业)/g)) years.add(match[1]);
  return [...years].sort();
}

export function inferMinimumDegree(value = ""): DegreeCode {
  if (/大专|专科/.test(value)) return "associate";
  if (/本科(?:学历|及以上)?/.test(value)) return "bachelor";
  if (/硕士(?:学历|研究生|及以上)?/.test(value)) return "master";
  if (/博士(?:学历|研究生|及以上)?/.test(value)) return "doctor";
  return "unknown";
}

export function parseExperienceYears(value = "") {
  if (!value || /不限|无经验|应届/.test(value)) return 0;
  const range = value.match(/(\d+)\s*[-—至]\s*\d+\s*年/);
  if (range) return Number(range[1]);
  const minimum = value.match(/(\d+)\s*年(?:以上|及以上|工作经验|经验)/);
  if (minimum) return Number(minimum[1]);
  const below = value.match(/(\d+)\s*年以下/);
  if (below) return Math.max(0, Number(below[1]) - 1);
  return null;
}

export function parseInternshipMonths(value = "") {
  const matched = value.match(/(?:至少|不少于|连续)?\s*(\d+)\s*个?月/);
  return matched ? Number(matched[1]) : null;
}

export function extractJsonArray<T>(html: string, property: string): T[] {
  const marker = `"${property}":`;
  const markerIndex = html.indexOf(marker);
  if (markerIndex < 0) throw new Error(`missing ${property}`);
  const start = html.indexOf("[", markerIndex + marker.length);
  if (start < 0) throw new Error(`invalid ${property}`);
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start; index < html.length; index += 1) {
    const character = html[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (character === "\\") escaped = true;
      else if (character === "\"") inString = false;
      continue;
    }
    if (character === "\"") inString = true;
    else if (character === "[") depth += 1;
    else if (character === "]") {
      depth -= 1;
      if (depth === 0) return JSON.parse(html.slice(start, index + 1)) as T[];
    }
  }
  throw new Error(`unterminated ${property}`);
}
