# 迭代面 · Career Loop

> 面向中国学生的岗位发现、目标简历、投递管理与面试迭代工作台。

[![CI](https://github.com/713626/diedaimian-career-loop/actions/workflows/ci.yml/badge.svg)](https://github.com/713626/diedaimian-career-loop/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-163f37.svg)](LICENSE)
[![Node](https://img.shields.io/badge/Node-%3E%3D22.13-7cab35.svg)](package.json)

![迭代面：从岗位发现到下一次 Offer](public/og-v2.png)

## 为什么做

学生求职通常被拆散在招聘网站、简历文件、表格和备忘录里。用户能看到很多职位，却很难持续回答四个问题：

1. 这个岗位我是否满足硬性资格？
2. 我当时使用了哪一版简历？
3. 这次投递的下一步是什么？
4. 上一次面试后，我具体改变了什么？

迭代面把这些动作串成一条可追溯闭环：

```text
学生画像 → 资格核验 → 目标简历 → 确认投递 → 下一步 → 面试复盘
```

完整的产品问题、第一性原理、指标体系与验证计划见[产品案例文档](docs/PRODUCT_CASE_STUDY.md)，运行项目后也可访问 `/case-study`。

## 产品亮点

- **资格优先**：资格状态与方向相关度分开，证据不足时显示“待核验”，不输出伪造的录用概率。
- **来源可解释**：真实职位与企业招聘首页分开统计，显示来源健康度、数据截至时间与旧缓存状态。
- **投递可追溯**：打开招聘页不等于完成投递；用户确认后才保存实际简历、投递日期和下一步。
- **简历有版本**：提供两种 A4 模板，简历快照可绑定目标岗位并关联到投递记录。
- **复盘有行动**：面试记录按照“事实—假设—三项行动”迭代，不冒充招聘方反馈。
- **本机数据优先**：不提供账户或云端工作区；用户数据保存在浏览器，可校验后导出、合并或完整恢复。

## 产品状态

这是一个可运行的产品作品与受控测试版本，不是已经规模化运营的招聘平台。

| 已实现 | 尚待验证或完成 |
|---|---|
| 国内公开职位聚合与来源健康状态 | 5–8 名目标学生任务测试 |
| 保守资格判断与可解释排序 | 动态职位源的长期授权审查 |
| 目标简历、投递确认和状态历史 | 生产域名、运营主体与告警值班 |
| 本机工作区安全备份与恢复 | 公开运营所需的资质与备案判断 |
| 构建、测试、健康检查与上线门禁 | 当前失效来源的持续治理 |

任何职位都应在企业原始招聘页再次核验。来源失败时，旧快照会被明确标记，并且不会被计入健康来源。

## 系统边界

```mermaid
flowchart LR
    U["学生浏览器"] --> UI["求职工作台"]
    UI --> LS["本机存储：简历、投递、复盘"]
    UI --> API["职位聚合 API"]
    API --> D1["D1：全站职位快照"]
    API --> S["企业公开招聘来源"]
    UI --> O["企业原始申请页"]
```

- 简历、求职画像、投递和面试复盘不经过服务端；
- D1 仅保存全站共享的职位目录快照、刷新租约和错误状态；
- 系统不绕过登录、验证码或其他访问控制；
- 官网目录入口不代表具体职位或当前招聘名额。

## 本地运行

需要 Node.js `>=22.13.0`。

```bash
npm ci
npm run dev
```

默认页面由开发服务器输出。生产构建与质量检查：

```bash
npm run lint
npm test
```

`npm test` 会先执行生产构建，再运行资格判断、职位时效、备份恢复、渲染内容和上线门禁测试。

### 环境变量

复制 `.env.example` 并填写：

```dotenv
NEXT_PUBLIC_OPERATOR_NAME=
NEXT_PUBLIC_PRIVACY_CONTACT=
NEXT_PUBLIC_SITE_URL=
```

这些字段为空时，`robots.txt` 会阻止抓取，`/api/health` 也不会报告生产就绪。

## 目录

```text
app/
  api/jobs/          职位聚合、缓存与来源健康度
  api/health/        生产健康检查
  case-study/        面向面试官的产品案例页
  lib/               资格判断、来源解析、备份校验
  page.tsx           求职闭环主界面
db/                  D1 当前数据模型
drizzle/             可审计的单一基线迁移
docs/                产品案例与设计说明
scripts/             上线门禁
tests/               产品规则与回归测试
```

## 数据来源与责任边界

当前代码读取部分企业无需登录即可访问的公开招聘数据，并将企业官网目录作为独立入口展示。公开可访问不当然等于允许长期自动聚合；正式公众运营前必须逐个完成来源条款、展示范围、更新频率与下架机制审查。

产品内的相关度、资格提示和面试假设均为辅助信息，不构成录用概率、就业保证或招聘企业意见。

进一步说明：

- [岗位来源说明](app/sources/page.tsx)
- [隐私政策](app/privacy/page.tsx)
- [用户协议](app/terms/page.tsx)
- [上线门禁](LAUNCH_CHECKLIST.md)
- [安全报告方式](SECURITY.md)

## 贡献与许可

欢迎提交可复现的缺陷、产品反馈和改进建议。开始前请阅读[贡献指南](CONTRIBUTING.md)与[行为准则](CODE_OF_CONDUCT.md)。

代码使用 [MIT License](LICENSE)。企业名称、职位信息、商标和第三方页面内容的权利仍归各自权利人。

---

Built by [Wang Yaoxiang](https://github.com/713626) as a product-management portfolio project. It emphasizes evidence, decision boundaries and measurable job-search actions rather than feature volume.
