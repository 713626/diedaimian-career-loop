# 迭代面上线门禁

代码门禁执行：

```bash
npm ci
npm run lint
npm test
npm audit --omit=dev --audit-level=high
```

部署前必须配置：

- `NEXT_PUBLIC_OPERATOR_NAME`：真实运营主体名称；
- `NEXT_PUBLIC_PRIVACY_CONTACT`：可实际处理删除、更正和来源异议的邮箱或其他联系渠道；
- `NEXT_PUBLIC_SITE_URL`：生产 HTTPS 根地址。

同时确认 Sites 访问模式与产品承诺一致：公开作品必须在获得明确发布批准后切换为 `public`，不能依赖 GPT 登录或绕过令牌；受控测试则保持仅所有者或明确白名单访问。

未配置时，`robots.txt` 会阻止抓取，`/api/health` 返回非就绪，避免测试站被误当成正式服务。部署后设置 `LAUNCH_CHECK_URL=https://你的域名` 并执行 `npm run check:launch`，它会验证首页、产品案例页、三份说明页、健康接口、内容类型和安全响应头。

仍需由运营者完成的外部门禁：

- 根据实际运营方式确认主体、网站备案及网络招聘服务相关资质；
- 审核每个动态职位源的使用条款、展示范围和下架流程；
- 用目标学生进行至少一轮任务测试，验证能否独立完成“找岗位—做简历版本—记录投递—面试复盘”；
- 给 `/api/health` 接入真实可触达的可用性告警；
- 建立隐私请求、来源更正和安全事件的处理人及响应时限。
