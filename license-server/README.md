# 商业授权服务（v2.3.0）

这是独立部署的授权 API，不与桌面客户端捆绑运行。生产环境请使用 HTTPS、托管 PostgreSQL 和平台 Secret 管理。

## 已实现接口

- `GET /health`：健康检查。
- `GET /admin`：开发者授权管理页面，可创建授权、查看绑定设备、解绑设备和撤销授权。
- `POST /v1/license/activate`：邮箱 + 授权码 + 设备 ID 激活；默认每份授权最多 2 台设备。
- `POST /v1/license/validate`：验证登录令牌、授权状态和设备状态。
- `POST /v1/admin/licenses`：管理员创建授权，响应中只在创建时返回一次明文授权码。
- `GET /v1/admin/licenses`：查看授权与设备。
- `POST /v1/admin/licenses/:id/revoke`：撤销授权并停用全部设备。
- `POST /v1/admin/licenses/:id/devices/:deviceId/unbind`：解绑指定设备。

管理员接口使用 `Authorization: Bearer ADMIN_API_KEY`。数据库只保存授权码 SHA-256 摘要，不保存明文。客户端令牌使用 HMAC-SHA256 签名，30 天过期（客户端每次启动验证时续期）；验证接口每次查询数据库，因此撤销和解绑可以即时生效。

## 本地运行

1. 安装 Node.js 20+ 和 PostgreSQL。
2. 在本目录执行 `npm install`。
3. 复制 `.env.example` 为 `.env`，配置数据库连接和两个独立随机密钥。
4. 在运行环境加载环境变量后执行 `npm start`。

不要将 `.env`、管理员密钥、令牌签名密钥或数据库凭据提交到 Git。

## 上线前必须完成

- 部署到有 HTTPS 的服务器/容器平台并配置 PostgreSQL 备份。
- 将桌面客户端的 `LICENSE_API_URL` 配置为真实 API 域名，然后重新构建安装包。
- 限制管理员 API 的网络访问，定期轮换管理员密钥。
- 完成真实 Windows 设备的激活、设备上限、解绑、撤销和断网测试。

## 安全边界

授权服务能提高转售门槛，但无法绝对阻止被修改的客户端绕过本地检查。不要把管理员密钥或签名密钥放入桌面客户端。真正敏感的商业逻辑应逐步迁移到服务端。
