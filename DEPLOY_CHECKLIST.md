# Apify Store 上架与 80% 分成开启指南（5 分钟操作清单）

本目录已是符合 2026 Apify Actor 规范的完整生产工程，代码、单元测试与本地实跑均已验证通过。你只需按以下 5 步完成账号绑定与推送上架：

1. **注册 Apify 账号并申请 Creator Plan（领测试额度）**：
   - 注册：https://console.apify.com/sign-up
   - 在 Billing / Payout Settings 绑定你的 **Wise（美元/欧元本地收款账号）或 PayPal** 用于每月自动结算 80% 开发者分成。
2. **本机安装 Apify CLI 并登录**：
   ```bash
   npm install -g apify-cli
   apify login
   ```
3. **一键推送构建至 Apify 云端**：
   ```bash
   cd /Users/maychao/Documents/Codex/挣钱/demand-hunter/jobs/apify-bounty-radar-actor
   apify push
   ```
4. **在 Apify Console 开启 Pay-Per-Event 变现（80% 分成）**：
   - 打开该 Actor 的 **Publication → Monetization** 标签页：
   - 定价模式选择 **Pay per event (PPE)**；
   - 新增计费事件：
     - Event name: `verified-opportunity`（与 `src/main.mjs` 中 `Actor.charge({ eventName: 'verified-opportunity', count: 1 })` 严格一致）
     - Price: 建议初期设为 `$0.01`（或 `$0.005` 快速冲调用量和好评，跑出首批付费调用后再按需求微调）
   - 在 **Settings** 中确认默认内存为 `256 MB`（降低平台计算扣费，最大化你的净分成）。
5. **公开发布到 Apify Store + 启用 MCP 发现**：
   - 将本目录 `README.md` 作为 Store 详情页介绍，添加分类标签 `Developer Tools`、`AI`、`Open Source`、`MCP`；
   - 点击 **Publish to Apify Store** 即可面向全球开发者与 AI Agent 开放按次付费调用！
