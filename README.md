# amazon-seller-agent

## v2.4.0 多模型 AI 助手（开发分支）

- 新增「AI 助手」页面，支持智谱 GLM、DeepSeek、阿里云百炼/通义千问、硅基流动及自定义 OpenAI 兼容接口。
- 默认优先推荐硅基流动免费模型 `THUDM/GLM-Z1-9B-0414`；使用前需买家自行注册、按平台要求完成认证并创建自己的 API Key。免费模型的可用性和限流以平台控制台为准。
- 支持附带本机商品基础资料进行选品、Listing、评论和运营咨询。
- API Key 通过 Electron `safeStorage` 加密后保存在当前 Windows 用户配置目录，不写入业务 localStorage，不随设置备份导出，也不包含在安装包内。
- 模型调用由 Electron 主进程发起，渲染页面不直接持有或发送 API Key。
- 当前 AI 助手为独立咨询入口；原有利润、费用、合规规则计算保持原样，不会被模型输出覆盖。
