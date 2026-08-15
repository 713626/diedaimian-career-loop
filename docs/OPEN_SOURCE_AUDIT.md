# 开源前审计记录

审计日期：2026-08-15

## 审计范围

- 当前工作树与唯一历史提交；
- 常见云密钥、GitHub Token、OpenAI Key、Slack Token 和私钥头；
- 邮箱、手机号、本机用户路径与 SSH 密钥文件名；
- 未使用的模板资产、示例代码和生成文件；
- D1 数据模型与迁移是否一致；
- README、许可证、安全政策和贡献入口。

## 处理结果

- 未发现密钥、Token、私钥、邮箱、手机号或 SSH 配置候选文件；
- 仓库是独立 Git 根目录，不包含上层超算或科研项目目录；
- 删除未使用的 starter 图片、图标和 D1 示例目录；
- 删除旧账户工作区与旧限流表迁移，重新生成只包含 `job_catalog_snapshots` 的单一基线；
- 保留 `.env.example`，继续忽略真实 `.env*`；
- 增加 MIT License、贡献指南、行为准则、安全政策和 Issue/PR 模板；
- README 改为面向产品面试官的公开项目首页。

## 仍需在首次 push 前人工确认

- 检查 `git diff`，确认没有误删个人工作；
- 确认作者名称和 MIT 授权意愿；
- 在 GitHub 创建仓库并开启 Private vulnerability reporting；
- 在仓库设置中启用 Secret scanning、Dependabot 和分支保护；
- 职位源在正式运营前仍须完成使用条款和展示授权审查；
- 在线演示发布后补充正式 URL，并重新执行生产上线门禁。

本次扫描使用规则匹配，只能降低误公开风险，不能替代 GitHub Secret scanning 或专业安全审计。
