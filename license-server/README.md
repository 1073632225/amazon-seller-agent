# Cloudflare 授权服务（v2.3.0）

使用 Cloudflare Workers + D1 + Resend。客户端 API 路径保持兼容：/health、/v1/license/*、/v1/admin/licenses*。

## 推荐部署方式：GitHub Actions

仓库已提供手动部署工作流：`.github/workflows/deploy-cloudflare.yml`。只有手动运行时才会部署，不会随普通代码提交自动发布。

### 一次性准备

1. 登录 Cloudflare，创建 D1 数据库，名称使用 `amazon-seller-agent-license`，复制数据库 UUID。
2. 创建 Cloudflare API Token，权限需允许管理 Workers 脚本和 D1 数据库；复制 Token 和 Cloudflare Account ID。
3. 在 Resend 验证你拥有的发件域名，并准备发件地址，例如 `Amazon Seller Agent <license@yourdomain.com>`。
4. 在 GitHub 仓库 Settings → Secrets and variables → Actions → New repository secret 中添加以下 Secrets：
   - `CLOUDFLARE_API_TOKEN`
   - `CLOUDFLARE_ACCOUNT_ID`
   - `ADMIN_API_KEY`（自行生成的高强度随机管理员密钥）
   - `LICENSE_TOKEN_SECRET`（独立于管理员密钥的高强度随机签名密钥）
   - `RESEND_API_KEY`
5. 不要把上述密钥发到聊天、写进代码或提交到 Git。

### 手动部署

1. 打开 GitHub 仓库 Actions → Deploy license API to Cloudflare → Run workflow。
2. 选择 `feature/commercial-licensing-v2.3.0` 分支。
3. 输入 D1 database ID 和 Resend 已验证的 MAIL_FROM。
4. 运行后工作流会安装 Wrangler、应用 D1 migrations、写入 Worker Secrets，并部署 Worker 与管理后台静态资源。
5. 从 Actions 日志记录部署输出的 Worker HTTPS 地址；随后把它写入 `app/license-config.json` 的 `apiBaseUrl`，再构建桌面安装包。

### 命令行部署（可选）

在本目录运行 `npm install`，然后 `npm run db:create`，将返回的 database_id 填入 `wrangler.toml`。运行 `npm run db:migrate:remote`，通过 `wrangler secret put` 设置三个 Secrets，最后运行 `npm run deploy`。

本地：`npm run check` 检查语法；`npm run dev` 启动 Wrangler 本地环境。CI 会应用本地 D1 migration 并执行 Worker dry-run bundle 检查。

## 环境与安全

`ADMIN_API_KEY`、`LICENSE_TOKEN_SECRET`、`RESEND_API_KEY` 必须使用 Worker Secrets，不可提交到 Git，也不可放入 Electron 客户端。`ALLOWED_ORIGINS` 可选配置为逗号分隔的浏览器来源；桌面端 file:// 的 null Origin 被允许。`MAIL_FROM` 必须属于 Resend 已验证域名。

Workers Free 当前每日 100,000 次请求；D1 Free 当前每日 5,000,000 行读取、100,000 行写入、总计 5GB；Resend Free 当前每月 3,000 封、每日 100 封。超出免费额度时请求可能被拒绝或需要升级。免费服务不提供商业级 SLA；上线前请在账户中设置支出限制。

## 迁移说明

此 Worker 取代原 Express/PostgreSQL 入口。D1 使用 SQLite 语法；时间字段统一保存 Unix 毫秒。旧 PostgreSQL 数据若已有真实授权记录，必须先导出并转换导入 D1，不能直接切换而丢失授权数据。当前部署仍需完成 Cloudflare 账户授权、创建 D1、设置 GitHub Actions Secrets 和真实 Resend 域名验证。
