# SpiritPal 发布与更新流程（Release Notes）

## 2026-11-28 发布说明（待发版）

### 用户可见变更

- 专注模式不再只是宠物坐下：开始番茄钟或托盘切换专注后，会抑制空闲/饥饿自动气泡与主动发言；结束专注后自动恢复。
- 桌面动作菜单与移动端「专注」页新增提醒节奏：关闭、每 5、10、15 分钟。桌面同时显示气泡，系统通知遵循设置中的总开关。
- 番茄钟支持 15/25/45/60 分钟，完成奖励与统计按实际时长结算。

### 安全变更

- 修复 `.petmod` 安装时模组 ID 可越界拼路径并在覆盖模式下删除目录的问题；非法 ID 在创建或删除动作前拒绝。

### 本次验证

- `pnpm exec vitest run --maxWorkers=2 --reporter=dot`：264 文件通过，3247 用例通过、11 跳过。
- `cargo test --lib`：358 项通过；`cargo clippy --lib -- -D warnings` 通过。
- `pnpm build`、`node scripts/obfuscate-and-sri.mjs`、`pnpm verify:sri`：通过，35 个前端产物与 SRI 清单一致。
- `pnpm lint`：0 error，保留与开工基线相同的 15 条既有 warning。
- Playwright Web E2E 未执行：本机缺少 `chromium_headless_shell-1243`；Qoder 内置 Browser 面板未显示，真实指针交互验收未完成。

### 跨平台打包验证清单

| 平台 | 构建命令 | 必验项 |
|---|---|---|
| Windows x64 | `pnpm tauri build --bundles nsis` | NSIS 安装/卸载、WebView2 引导、托盘开始/停止专注、通知授权与拒绝、重启后提醒节奏保留、`.sig` 与 `SHA256SUMS.txt` |
| Linux x64 | `pnpm tauri build --bundles appimage,deb` | WebKit2GTK 4.1 依赖、AppImage/deb 安装、托盘与通知、后台节流后倒计时、更新包验签 |
| macOS | `pnpm tauri build --bundles dmg` | NSPanel 不抢焦点、跨 Space、通知权限、DMG 安装；当前未签名/未公证，不能视为可正式分发 |
| Android | `scripts/build-android-release.bat` | arm64 APK、通知权限、切 Tab 不丢计时、后台恢复、SRI 与 JNI keeps 守卫；不下载模型权重时跳过端侧模型用例 |

> 本轮只在 Windows 本机完成前端生产构建、Rust 单测和静态门禁；未生成或上传任何安装包，未 push。

## 更新机制原理（无需自建服务器）

Tauri 的自动更新使用 **GitHub Releases 作为静态托管**：
1. 发布新版时把安装包（NSIS/dmg/AppImage/deb）上传到 GitHub Releases；
2. 在仓库维护一个 `updates.json`：记录每个平台的版本号、安装包下载地址、签名；
3. 应用启动时访问 `tauri.conf.json` 中配置的 updater 端点（`updates.json` 地址），发现新版本即提示用户下载更新；
4. 下载的更新包用内嵌公钥验证签名，防篡改。

**成本**：GitHub 免费仓库即可，无服务器、无流量费（Releases 附件下载免费）。

## 发布前必做（更新于 2026-09-04）

| # | 事项 | 状态 |
|---|---|---|
| 1 | 自动更新决策：2026-09-04 曾关闭（端点 `spiritpal/spiritpal-app` 404 死链）；**2026-09-10 起重新启用**（commit `f9e0f43`：`plugins.updater.active=true` + `createUpdaterArtifacts=true`，endpoints 修正为 ReSerendipity/SpiritPal，对应 P0-1.1）。当前状态：**已启用**，`updates.json` 随 v0.1.0 发布链维护（2026-09-15 核对）。 | 已重新启用 |
| 2 | 更新签名密钥：secrets `TAURI_SIGNING_PRIVATE_KEY` / `_PASSWORD` 已接入 release.yml；私钥离线保管；`pubkey` 与私钥**配对未验证**（重新开启自动更新前必须核对）。 | ◐ 接入未验证 |
| 3 | 版本一致性门禁：`scripts/sync-version.mjs`（以 package.json 为单一事实来源）+ docs-consistency `version-consistency` job + `verify-release-version.yml`（tag 与三处版本一致校验）。 | ✅ 2026-09-04 已建 |
| 4 | 发布后验证：安装旧版 → 触发更新检查 → 确认提示与安装成功（自动更新关闭期间不适用）。 | ☐ 待重启后执行 |

## 平台分发可用性（2026-09-04 评估）

| 平台 | 打包 | 代码签名 | 分发状态 |
|---|---|---|---|
| Linux（AppImage/deb） | ✅ | 无强制要求 | ✅ **当前唯一完整可用** |
| Windows（NSIS） | ✅ | 未签名（`certificateThumbprint: null`） | ⚠️ 可用，SmartScreen 蓝屏门槛高 |
| macOS（DMG） | ✅ | 未公证（`signingIdentity: null`）+ `macOSPrivateApi: true` | ❌ Gatekeeper 阻止；与 MAS 上架互斥，**实验性** |
| Android / 移动端 | 配置存在（硬编码口令已移除，P1-3） | 需 keystore.properties | ❌ 不在 release 矩阵，**未投产/实验性** |

- 建议聚焦 Linux + Windows 作正式分发渠道；macOS 需 Developer ID 证书 + notarytool 公证后方可启动绕过 Gatekeeper（非 MAS 路线）。
- 发布时向用户如实说明：Windows 首次运行可能触发 SmartScreen，不教用户关闭系统安全设置。

## 签名密钥风险提示

- **私钥泄露** = 攻击者可构造带合法签名的恶意更新，推送给全体用户——私钥只存离线介质，不进仓库、不进 CI 明文；
- **私钥丢失** = 无法再发更新（已有客户端只能手动更新）；
- 建议：私钥加密备份至密码管理器/离线保险库。

## 版本约定

- 语义化版本号（major.minor.patch）；`updates.json` 中版本号与安装包一致；
- 每次发布更新 CHANGELOG。

*本说明为初稿参考，不构成正式法律意见。*
