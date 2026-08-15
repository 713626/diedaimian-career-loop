import { LegalShell } from "../legal-shell";

const liveSources = ["百度校招", "百度实习", "腾讯中国区职位", "搜狐畅游", "盛趣游戏", "韶音科技", "搜狐", "岚图汽车", "绿盟科技"];

export default function SourcesPage() {
  return <LegalShell eyebrow="DATA SOURCES" title="岗位来源与更新说明">
    <section><h2>动态职位源</h2><p>{liveSources.join("、")}。系统只读取无需登录即可访问的公开页面或公开返回接口，不绕过验证码、账号权限或其他访问控制。</p></section>
    <section><h2>更新机制</h2><p>全站共享一份持久化职位快照和刷新租约，避免每位用户分别抓取。页面可见时会检查快照新鲜度；刷新失败时可短期使用最近可用版本，并在来源状态中标记缓存、失败或截断。</p></section>
    <section><h2>官网入口</h2><p>能源央企、互联网、通信和智能制造企业的官网目录与真实职位分开显示，不计入岗位总数。入口可访问不代表存在适合你的职位或当前招聘名额。</p></section>
    <section><h2>更正与下架</h2><p>如果你是招聘信息权利人，或发现职位已关闭、地点错误、链接失效，可以通过页面底部渠道提供来源链接和更正理由。运营者核验后应及时修正或下架。</p></section>
  </LegalShell>;
}
