# SpiritPal 代码审查、专注模式增强与安全审计报告

- 日期：2026-11-28
- 仓库：`C:/Users/Doro/APP/repository/SpiritPal`
- 基线：`main @ 30467946ea4becc9ed27edf5fc59ea3d0fd0a272`，与 `origin/main` 同步，开工时工作区干净。
- 约束：未 push、未提交、未删除用户数据、未下载模型权重、未伪造 UI 或截图。

## 结论摘要

| 区块 | 结论 | 状态 |
|---|---|---|
| 代码审查 | 无 P0；5 项 P1、4 项确定 P2，另有 3 项需运行验证的性能/竞态风险 | 已列清单，未做无关重构 |
| 功能开发 | 采用影响面最小的 A 方案：复用现有番茄钟与静默模式，新增关闭/5/10/15 分钟提醒节奏 | 已落地，桌面与移动端共用设置 |
| 安全审计 | 发现并修复 1 项 P0 模组路径越界删除；更新链不可用、权限、模型边界、SSRF、依赖漏洞等仍需跟进 | P0 已修，其余未擅自升级 |
| 结构文档 | 已梳理 Rust/React/artifacts 分层、构建链与发布清单 | 已补 README、CHANGELOG、发布说明与本报告 |

---

## 一、代码审查

### 1.1 Tauri 前后端通信

#### P1-1 Windows 单实例保护实际被关闭

- **位置**：`src-tauri/src/setup/mod.rs:21-25`、`src-tauri/src/lib.rs:272-275`。
- **原因**：`setup_environment()` 无条件设置 `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--ignore-gpu-blocklist`；随后 `run()` 仅凭该变量存在就判定为 WebDriver 自动化，跳过 `tauri-plugin-single-instance`。
- **触发**：正常 Windows 用户二次启动应用。
- **修法**：使用专用自动化标志或解析真实 msedgedriver 参数；在完成自动化判断后再合并浏览器参数。

#### P1-2 MCP 请求会跨窗口重复执行

- **位置**：`src-tauri/src/mcp_bridge.rs:112-115`、`src/main.tsx:374-377`、`src/lib/system/mcpAppBridge.ts:61-69`。
- **原因**：Rust 用全局 `app.emit("mcp://request")`，而每个 WebView 的 `main.tsx` 都启动 MCP 桥。聊天/设置窗口打开后，同一工具调用会被多个窗口执行；首个响应移除 PENDING 后，其余窗口的副作用仍已发生。
- **修法**：改为 `emit_to("pet-window", ...)`，并只在宠物窗口启动桥。

#### P1-3 流式聊天按 chunk 全量持久化

- **位置**：`src/stores/chatStore.ts:443-459`、`src/stores/chatStore.ts:629-637`、`src/lib/data/db.ts:910-913`。
- **原因**：每个微任务 flush 都更新 Zustand；persist 的 `partialize` 仍序列化全部会话和消息，经 `sp_settings_set` 写整个 JSON blob。长会话流式输出会产生大 IPC payload 与持续加密/SQLite 写入。
- **修法**：流式阶段仅更新内存，按时间或结束 flush；长期改为按会话/消息增量持久化并限制单次 payload。

#### P1-4 异步 `listen` 存在卸载竞态

- **位置**：`src/lib/system/windowEventBus.ts:335-350`。
- **原因**：清理时 `unlisten` 可能仍为 `null`；Promise 完成后才赋值，随后不会退订。快速卸载、路由切换或 StrictMode 会留下监听器。`usePetSensors`、`useMiniMode` 有同类模式。
- **修法**：注册完成后检查 `cancelled`，若已卸载立即调用取消函数。

#### P1-5 Live2D 初始化期间卸载会泄漏 Pixi Application

- **位置**：`src/components/Live2DRenderer.tsx:176-198`、`src/components/Live2DRenderer.tsx:293-312`。
- **原因**：`new Application()` 在 `await app.init()` 前创建，但 `appRef.current` 在 await 后才赋值；初始化未完成时 cleanup 看不到局部 `app`。
- **修法**：await 后先检查 `destroyed` 并销毁局部 app；cleanup 同时处理局部变量与 ref。

### 1.2 托盘与窗口行为

- 三个窗口的关闭请求都会 hide 并 `prevent_close`，不会销毁 WebView：`src-tauri/src/lib.rs:729-740`。这保留了托盘常驻体验，但聊天/设置窗口的全局监听、定时器和 MCP 桥也会继续常驻，是 CPU/内存问题被放大的结构性原因。
- 未发现“关闭即退出”或二次启动强制抢焦点的 P0；当前单实例回调只 `show()` 不 `set_focus()`：`src-tauri/src/lib.rs:275-285`。

### 1.3 长时驻留内存与 CPU

#### P2-1 全局键鼠监听无法真正停止

- **位置**：`src-tauri/src/device.rs:236-297`、`src-tauri/src/device.rs:317-325`。
- **原因**：stop 只清 `IS_LISTENING`，阻塞中的 `rdev::listen` 不退出；再次 start 会新增线程/系统钩子，旧回调空转。
- **修法**：使用可取消监听器，或进程内只保留一个 listener，用独立 `enabled` 标志控制。

#### P2-2 IPC 超时定时器未回收

- **位置**：`src/lib/system/tauriInvoker.ts:71-75`、`src/lib/system/tauriInvoker.ts:111-119`。
- **原因**：每次 invoke 创建 30 秒 setTimeout，Promise 提前完成时不 `clearTimeout`。高频轮询会积累定时器与 GC 压力。
- **修法**：settle 时清理定时器。

#### P2-3 macOS/Linux 同步命令阻塞主线程

- **位置**：`src-tauri/src/commands/window.rs:566-571`、`src/lib/ai/contextAwareness.ts:169-173`。
- **原因**：`get_active_window` 同步调用 `osascript`/`xdotool`，前端每 10 秒轮询。
- **修法**：改 async + `spawn_blocking` 或原生 API，并合并轮询。实际卡顿幅度需平台运行验证。

#### P2-4 托盘图标双写

- **位置**：`src/hooks/pet/usePetWindows.ts:181-195`、`src/components/PetWindow.tsx:1166-1176`。
- **原因**：状态变化时写纯色图标，宠物窗口又每 3 秒写当前精灵 PNG，两者互相覆盖。
- **修法**：保留单一图标来源；状态变化只更新 tooltip，或统一由渲染管线驱动。

### 1.4 需运行验证的风险

- **P2 常驻空转渲染**：`src/hooks/usePetGaze.ts:54-79` 静止时仍每帧写 transform；`src/lib/system/runtimeMonitor.ts:148-225` 每窗口 60fps 采样并每 5 秒扫描 DOM，且 `src/main.tsx:192-194` 在每个窗口启动。建议静止即停 loop，仅主窗口按需采样。
- **P2 窗口创建竞态**：`src/lib/system/appWindows.ts:60-85` 先查后建，无 singleflight；与托盘并发时可能竞争同一 label。建议收敛到 Rust 单一 ensure 命令或跨窗口共享创建锁。
- **P2 高频缩放加密**：`src/components/PetWindow.tsx:1387-1395` 每次滚轮更新设置，经 `src/stores/settingsStore.ts:102-104` 触发加密持久化。建议防抖并缓存机器 ID/派生密钥。

---

## 二、功能开发：专注模式与提醒节奏

### 2.1 三套方案与取舍

| 方案 | 做法 | 优点 | 代价 | 结论 |
|---|---|---|---|---|
| A | 复用现有番茄钟、静默模式与设置 store，增加提醒间隔和通知 | 无 Rust 命令变化、无依赖升级、可回退；桌面/移动端共用 | 关闭 WebView 后提醒不可靠 | **推荐，已落地** |
| B | Rust 后台调度专注与提醒 | 关窗后可靠、系统级常驻 | 新命令/权限/跨平台测试/迁移 | 未选 |
| C | 完整专注套件：长短休息、日历免打扰、白名单、统计 | 能力最完整 | 影响面与验证成本最大 | 未选 |

### 2.2 实现内容

- 新增持久化设置 `focusReminderIntervalMinutes`，默认 10 分钟：`src/lib/data/types.ts:578`、`src/stores/settingsStore.ts:30`。
- 统一四档节奏与去重算法：`src/lib/nurture/focusReminders.ts:4-20`；系统通知遵循总开关并处理授权拒绝：`src/lib/nurture/focusReminders.ts:22-33`。
- 专注模式复用静默管理器，只解除由专注引起的静默，不误关手动/会议静默：`src/lib/system/focusMode.ts:3-17`。
- 桌面动作菜单可直接切换提醒节奏：`src/components/pet/PetActionList.tsx:175-187`。
- 桌面倒计时按节点提醒，同一节点不重复：`src/components/PomodoroOverlay.tsx:81-85`；开始/停止/完成接入专注模式与通知：`src/components/PetWindow.tsx:1247-1256`、`src/components/PetWindow.tsx:1301-1310`、`src/components/PetWindow.tsx:1631-1638`。
- 托盘开始番茄钟会开启专注；托盘“专注模式”变为真实开关：`src/hooks/pet/usePetWindows.ts:110-129`。
- 专注期间抑制空闲与饥饿自动气泡：`src/hooks/pet/usePetTimers.ts:97-115`。
- 移动端专注页提供相同四档配置、通知与专注状态：`src/mobile/MobileNurturingView.tsx:129-142`、`src/mobile/MobileNurturingView.tsx:391-404`。
- 桌面完成奖励从固定 25 分钟改为按实际时长结算：`src/components/PetWindow.tsx:1301-1306`。

### 2.3 自测命令与结果

| 命令 | 结果 |
|---|---|
| `pnpm exec vitest run src/lib/nurture/__tests__/focusReminders.test.ts src/components/__tests__/PomodoroOverlay.test.tsx src/components/__tests__/PetActionList.test.tsx src/mobile/mobilenurturingview.pomodoro.test.tsx src/hooks/pet/usePetWindows.test.tsx src/lib/system/__tests__/i18n-completeness.test.ts` | 6 文件、23 用例通过 |
| `pnpm exec vitest run --maxWorkers=2 --reporter=dot` | 264 文件通过；3247 用例通过、11 跳过 |
| `cargo test --lib` | 358 项通过 |
| `cargo clippy --lib -- -D warnings` | 通过 |
| `pnpm build` | 通过 |
| `node scripts/obfuscate-and-sri.mjs && pnpm verify:sri` | 通过；35 个 dist 产物与 SRI 清单一致 |
| `pnpm lint` | 0 error；保留开工基线相同的 15 条既有 warning |
| `pnpm exec prettier --write <本轮改动文件>` | 已执行；未格式化无关文件 |

新增回归测试覆盖提醒开关、非法间隔、节点去重、后台跳过、完成时刻不重复提醒、通知授权、桌面菜单与移动端配置：`src/lib/nurture/__tests__/focusReminders.test.ts:19-56`、`src/components/__tests__/PomodoroOverlay.test.tsx:15-49`、`src/components/__tests__/PetActionList.test.tsx:8-45`、`src/mobile/mobilenurturingview.pomodoro.test.tsx:58-84`。

### 2.4 跨平台打包验证清单

| 平台 | 命令 | 验证重点 |
|---|---|---|
| Windows x64 | `pnpm tauri build --bundles nsis` | 安装/卸载、WebView2、托盘开始/停止、通知授权/拒绝、重启后设置保留、`.sig`、`SHA256SUMS.txt` |
| Linux x64 | `pnpm tauri build --bundles appimage,deb` | WebKit2GTK 4.1、AppImage/deb、托盘与通知、后台节流恢复、更新验签 |
| macOS | `pnpm tauri build --bundles dmg` | NSPanel 不抢焦点、跨 Space、通知权限、DMG；当前未签名/未公证 |
| Android | `scripts/build-android-release.bat` | arm64 APK、切 Tab 不丢计时、后台恢复、SRI 与 JNI keeps；不下载模型权重时跳过端侧模型用例 |

本轮未生成或上传安装包；Windows 本机只完成前端生产构建、Rust 单测与静态门禁。

---

## 三、安全审计

### 3.1 P0：`.petmod` 越界删除（已修复）

- **原问题**：`petmod.json.id` 未校验即用于 `PathBuf::join`；绝对路径或 `..` 可逃离 `targetDir`，`overwrite=true` 时先 `remove_dir_all`。证据为当前读取清单与拼接位置 `src-tauri/src/petmod.rs:726-744`、删除位置 `src-tauri/src/petmod.rs:756-759`。
- **修复**：新增单普通目录名校验，拒绝空值、`.`、`..`、正反斜杠、盘符与绝对路径：`src-tauri/src/petmod.rs:228-241`；在 join/delete 前调用：`src-tauri/src/petmod.rs:742`。
- **回归测试**：`src-tauri/src/petmod.rs:839-857`。
- **残余风险**：模组声明哈希未强制比较、整包读内存、解压无条目/总量/压缩比配额：`src-tauri/src/petmod.rs:121-133`、`src-tauri/src/petmod.rs:153-180`、`src-tauri/src/petmod.rs:667-693`；前端升级器也未消费注册表 `sha256`：`src/lib/data/modUpdater.ts:141-148`。

### 3.2 P1：插件与文件权限

- `store:default` 实际开放 load/get/set/delete/clear/reset/entries/save 等全部操作：`src-tauri/capabilities/default.json:35-40`、`src-tauri/capabilities/settings-window.json:22-28`。settings 窗口同时有写文件与删除权限：`src-tauri/capabilities/settings-window.json:41-48`。
- `read_text_file` 只 canonicalize 和限制 1MB，没有根目录白名单：`src-tauri/src/character_import.rs:75-93`；Agent 文件工具使用敏感目录黑名单而非用户授权根目录：`src-tauri/src/system_tools.rs:1234-1285`。
- **加固**：移除 `store:default`，改固定文件 Rust API；文件工具使用用户确认的根目录白名单，显式拒绝启动项、凭据目录和敏感路径。

### 3.3 P1：本地模型/资源加载边界

- LLM `config_path` 直接进 Kotlin 加载：`src-tauri/src/ondevice/engine.rs:437-457`；图像模型目录与请求中的输入/输出路径未在 Rust 侧做 canonical containment：`src-tauri/src/ondevice/image.rs:288-312`。
- 路径级 `verify_sha` 是恒真占位：`src-tauri/src/ondevice/models.rs:132-135`。
- MNN APK 构建期下载只验 HTTPS 与体积下限，无固定 SHA-256：`scripts/download_mnn_engine.py:74-92`。图像 AAR 已有固定哈希，可作为补齐范式：`scripts/fetch_qwen_image_engine.py:58-59`、`scripts/fetch_qwen_image_engine.py:145-152`。
- Android 外部模型目录被放宽到 `0771/0777`：`src-tauri/src/ondevice/engine.rs:136-152`。
- **加固**：模型/config/输出 canonical 后限制在专用根目录，拒绝符号链接；加载前验证签名清单；APK 固定摘要并校验提取库；目录权限改 `0700/0770`。

### 3.4 P1：HTTP 代理 SSRF 防护可绕过

- **位置**：`src-tauri/src/http_proxy.rs:99-129`、`src-tauri/src/http_proxy.rs:167-176`、`src-tauri/src/http_proxy.rs:197-223`。
- **原因**：只检查字面 IPv4 与端口，不解析 DNS、不识别 IPv6 ULA/映射地址；reqwest 默认跟随重定向且不复核；响应先完整缓冲再检查大小，上限还可由调用方放大。
- **加固**：解析并钉住目标 IP，逐跳复核或禁用重定向，补齐 IPv6；回环仅允许显式配置端点；服务端固定硬上限并流式读取。

### 3.5 P1：更新链当前不可用，发布门禁未真正验签

- 前端 `checkForUpdates()` 恒返回“无更新”：`src/lib/system/updater.ts:75-78`，手动检查与安装入口因此不可达。
- `updates.json` 仍指向 draft `untagged-*` URL：`updates.json:8`、`updates.json:12`。
- CI 只检查 `.sig` 存在和 minisign 头，不实际验证产物签名/哈希/版本/URL：`.github/workflows/release.yml:274-292`、`.github/workflows/release.yml:323-344`。
- **加固**：恢复检查入口；使用规范 tag URL；CI 对每个平台实际验签并核对产物、`SHA256SUMS.txt`、版本和平台集合。

### 3.6 P2：本地服务认证与可用性

- sidecar 未配置 token 时直接放行，而手动 bootstrap 正是不设 token：`src-tauri/memory_sidecar/server.py:28-41`、`src-tauri/memory_sidecar/server.py:113-122`。
- MCP bridge 单线程阻塞读取，无超时；未认证慢连接可堵住监听循环：`src-tauri/mcp-server/src/lib.rs:28-32`、`src-tauri/mcp-server/src/lib.rs:131-140`。
- **加固**：sidecar 缺 token 拒绝启动并使用 CSPRNG；MCP 每连接独立处理，设置读写超时、请求上限和并发限制。

### 3.7 P2：深链可无确认消耗物品

- `spiritpal://feed` 接受任意 `item_id`，未知时回退首个食物并直接 `useItem`：`src/lib/system/widgetState.ts:93-115`、`src/lib/system/widgetState.ts:217-232`。
- **加固**：widget 深链使用一次性 nonce，或消耗前要求用户确认。

### 3.8 P2：构建占位符可能进入发布包

- `src-tauri/build.rs:2-17` 在 externalBin 缺失时写 shell 占位符并继续构建。CI 虽先编译 MCP，但本地/异常流水线可能把“看起来构建成功”的占位 sidecar 打包。
- **加固**：release 构建缺 externalBin 直接失败；占位符仅允许显式测试开关。

### 3.9 依赖审计与升级影响面

本轮未升级任何依赖。

- `cargo audit -f src-tauri/Cargo.lock`：**9 条漏洞**。
  - `cookie 0.18.1`：RUSTSEC-2026-0594，修 `>=0.18.3`。
  - `url 2.5.8`：RUSTSEC-2026-0592，修 `>=2.5.9`。
  - `zip 4.6.1`：RUSTSEC-2026-0367/0368/0369/0429/0545/0548。
  - 直接依赖 `zip 9.0.4`：RUSTSEC-2026-0548，修 `>=9.0.5`。
  - 证据：`src-tauri/Cargo.lock:5444-5474`、`src-tauri/Cargo.lock:7315-7328`。
- `pnpm audit --prod --json --registry=https://registry.npmjs.org`：**9 条**（1 low、8 moderate、0 high/critical），全部位于 MCP SDK 的 Hono/`@hono/node-server`/`qs` 链；当前 override 仍低于修复版：`pnpm-workspace.yaml:22-23`。

**升级影响面**

- Rust：`tauri-plugin-updater 2.13.3 → 2.14.1` 可将传递 `zip 4` 带到 9；直接 `zip 9.0.4 → 9.0.5`；`cookie/url` 横跨 reqwest 0.12/0.13、tauri、wry。需更新 `Cargo.lock`，重跑 Windows/Linux/macOS 编译、更新下载/验签/安装、`cargo test/audit` 与 Android 交叉编译。
- npm：提升 `hono`/`qs` override，并核对 `@hono/node-server`；主要影响 MCP SDK 运行时与锁文件。需重跑全量 Vitest、MCP stdio/SSE smoke、前端构建与 SBOM。

---

## 四、结构梳理与文档

### 4.1 目录职责树

基线受版本控制文件 1388 个；物理目录约 2.5GB，差异主要来自 node_modules、dist、target、artifacts 等忽略项。

```text
SpiritPal/
├─ src/                         # React 前端，634 个 tracked 文件
│  ├─ main.tsx / App.tsx        # 启动与窗口路由
│  ├─ components/               # 桌面 UI、宠物/番茄钟/设置
│  ├─ mobile/                   # Android 适配视图
│  ├─ stores/                   # Zustand 状态与持久化
│  ├─ hooks/                    # 宠物行为、窗口、传感器、计时
│  └─ lib/
│     ├─ ai/                    # Provider、对话、情绪、上下文
│     ├─ data/                  # SQLite/类型/角色/设置
│     ├─ memory/                # 本地 embedding、加密记忆、sidecar 客户端
│     ├─ nurture/               # 养成、任务、番茄钟、提醒
│     ├─ render/                # Pixi/Live2D/精灵/气泡/托盘渲染
│     └─ system/                # Tauri IPC、窗口、通知、MCP、安全封装
├─ src-tauri/                   # Rust/Tauri，495 个 tracked 文件
│  ├─ src/commands/             # IPC 命令
│  ├─ src/setup/                # 窗口/托盘/环境装配
│  ├─ src/ondevice/             # Android 端侧 LLM/图像桥
│  ├─ capabilities/             # 分窗口权限
│  ├─ mcp-server/               # externalBin MCP sidecar
│  ├─ memory_sidecar/           # Python cognee sidecar
│  ├─ gen/android/              # Gradle/Kotlin/JNI 工程
│  ├─ binaries/                 # 分平台 MCP 可执行文件
│  └─ patches/                  # rustix 本地补丁
├─ scripts/                     # 构建、SRI、审计、Android 守卫
├─ tests/ + perf/               # Playwright 与性能脚本
├─ docs/                        # 公开文档、ADR、执行记录
├─ _archive/                    # 已关闭历史记录，3 个 tracked 文件
├─ .ci/security_baseline.json   # 依赖漏洞棘轮基线
└─ artifacts/                   # 本地安装包/日志/证据，全部忽略、0 tracked
```

### 4.2 关键入口与构建链

- 前端入口：`src/main.tsx:404-412` 动态加载 `App` 并挂载 React；Vite 固定 `127.0.0.1:5223`：`vite.config.ts:22-27`。
- 前端生产构建：`package.json:8` 执行 `tsc -b && vite build`；Vite 按 React/Tauri/Pixi/Live2D/AI/MCP/i18n 拆 chunk：`vite.config.ts:46-89`。
- Tauri 开发/构建：`src-tauri/tauri.conf.json:7-10` 指定 `dist`、devUrl 与 beforeBuildCommand；构建时额外执行混淆和 SRI 生成。
- Rust 入口：`src-tauri/src/main.rs:16-18` 调用 `spiritpal_lib::run()`；装配与命令注册在 `src-tauri/src/lib.rs:229`、`src-tauri/src/lib.rs:368`、`src-tauri/src/lib.rs:559`。
- 打包资源：`src-tauri/tauri.conf.json:63-69` 包含 MCP externalBin、`public/pets` 与 `memory_sidecar`。
- 发布链：`.github/workflows/release.yml:40-46` 仅 Windows/Linux；`tauri-action` 在 `.github/workflows/release.yml:150-173` 构建并验 SRI，随后包大小/基线门禁与 `publish-updates` 收尾。

### 4.3 常用命令

```bash
pnpm install
pnpm dev
pnpm tauri dev
pnpm build
pnpm tauri build
pnpm lint
pnpm test
pnpm exec vitest run --maxWorkers=2 --reporter=dot
pnpm test:e2e
cd src-tauri && cargo test --lib
cd src-tauri && cargo clippy --lib -- -D warnings
node scripts/obfuscate-and-sri.mjs
pnpm verify:sri
node scripts/lint-capabilities.mjs
python scripts/check_spec_refs.py
python .github/scripts/check_layout.py
```

### 4.4 发布说明

已补：

- `README.md:32`、`README.md:92`：中文专注/提醒能力与使用入口。
- `README.md:137`、`README.md:197`：英文对应说明。
- `CHANGELOG.md:10-22`：Unreleased 新增、安全与文档条目。
- `docs/RELEASE_NOTES.md:3-45`：用户可见变更、验证结果与跨平台打包清单。
- `docs/README.md:64-65`、`docs/INDEX.md:78-80`：本报告索引。

---

## 五、验证矩阵与未执行项

| 项目 | 开工基线 | 本轮结果 |
|---|---|---|
| Vitest | 261 文件 / 3236 通过 / 11 跳过 | 264 文件 / 3247 通过 / 11 跳过；限 2 worker 后无 teardown RPC 错误 |
| Rust | 355 通过 / 1 SRI 失败 | 358 全通过；SRI 清单已随本轮前端重建 |
| ESLint | 0 error / 15 warning | 0 error / 同 15 条既有 warning，本轮零新增 |
| Prettier | 27 个既有文件不合规 | 本轮改动文件已格式化；全局既有红灯未扩散 |
| Playwright Web E2E | 缺 `chromium_headless_shell-1243`，未运行 | 仍未运行 |
| Qoder Browser | 面板不可见，指针动作被宿主拒绝 | 已启动 dev server 并打开页面，仍无法进行真实指针验收 |
| 跨平台安装包 | 未构建 | 未构建；清单已提供 |
| 远程发布 | 未授权 | 未 push、未打 tag、未上传 |

**限制说明**：真实 UI 交互、Windows NSIS 安装、Linux/macOS 包、Android 真机通知与后台恢复均未在本轮执行；报告不把静态检查或组件单测冒充为真机验收。
