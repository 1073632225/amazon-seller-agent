# Cloudflare 授权服务（v2.3.0）

使用 Cloudflare Workers + D1 + Resend。客户端 API 路径保持兼容：/health、/v1/license/*、/v1/admin/licenses*。

## 部署步骤
1. 在 Cloudflare 创建 Workers Free 项目和 D1 数据库。
2. 在本目录运行 npm install，再运行 npm run db:create。
3. 将创建命令返回的 database_id 填入 wrangler.toml。
4. 运行 npm run db:migrate:remote。
5. 用 wrangler secret put ADMIN_API_KEY、wrangler secret put LICENSE_TOKEN_SECRET、wrangler secret put RESEND_API_KEY 设置三个密钥。
6. 将 wrangler.toml 中 MAIL_FROM 改为 Resend 已验证域名的发件地址，并完成 DNS 验证。
7. 运行 npm run deploy；验证 /health、验证码邮件、激活、双设备上限、续期、解绑、暂停和撤销。

本地：npm run check 检查语法；npm run dev 启动 Wrangler 本地环境。首次本地运行需执行本地 D1 migration。

## 环境与安全
ADMIN_API_KEY、LICENSE_TOKEN_SECRET、RESEND_API_KEY 必须使用 Worker Secrets，不可提交到 Git，也不可放入 Electron 客户端。ALLOWED_ORIGINS 可选配置为逗号分隔的浏览器来源；桌面端 file:// 的 null Origin 被允许。MAIL_FROM 必须属于 Resend 已验证域名。

Workers Free 当前每日 100,000 次请求；D1 Free 当前每日 5,000,000 行读取、100,000 行写入、总计 5GB；Resend Free 当前每月 3,000 封、每日 100 封。超出免费额度时请求可能被拒绝或需要升级。免费服务不提供商业级 SLA；上线前请在账户中设置支出限制。

## 迁移说明
此 Worker 取代原 Express/PostgreSQL 入口。D1 使用 SQLite 语法；时间字段统一保存 Unix 毫秒。旧 PostgreSQL 数据若已有真实授权记录，必须先导出并转换导入 D1，不能直接切换而丢失授权数据。当前部署仍需完成 Cloudflare 账户授权、创建 D1、设置 Secrets 和真实 Resend 域名验证。
