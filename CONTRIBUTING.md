# 贡献指南

感谢你关注迭代面。这个仓库既是可运行产品，也是一个强调证据、边界和验证计划的产品管理案例。

## 可以贡献什么

- 可复现的产品或工程缺陷；
- 学生求职主路径中的信息架构、可用性和无障碍改进；
- 资格判断中的误排除样例及其公开来源证据；
- 测试、文档、性能和数据恢复改进；
- 已确认允许读取与展示的新职位来源方案。

请不要提交：

- 真实简历、电话、邮箱、投递记录或面试内容；
- 绕过登录、验证码、访问控制或来源限流的实现；
- 没有出处的招聘信息、录用概率或用户研究结论；
- 密钥、Token、Cookie、内部接口凭据或生产数据。

## 本地开发

需要 Node.js `>=22.13.0`。

```bash
npm ci
npm run dev
```

提交前执行：

```bash
npm run lint
npm test
```

如果修改 D1 模型，还需要执行 `npm run db:generate`，并确认新迁移只包含预期表和字段。

## 提交方式

1. 先创建 Issue，说明用户问题、复现证据和期望结果；
2. 每个 Pull Request 只解决一个明确问题；
3. 补充或更新相应测试；
4. 在 PR 中说明产品影响、数据边界、风险和回滚方式；
5. 不要把“假设”写成已验证事实。

提交信息建议使用简洁的动词开头，例如：

```text
Fix stale source health accounting
Add safe workspace backup import
Clarify qualification uncertainty
```

所有贡献都需要遵守[行为准则](CODE_OF_CONDUCT.md)。提交代码即表示你同意按本仓库的 [MIT License](LICENSE) 提供该贡献。
