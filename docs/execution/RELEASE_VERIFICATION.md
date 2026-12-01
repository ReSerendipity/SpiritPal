# Release 发布验收清单（P1-1）

> 任务书 2026-09-10 P1-1「发布回读验证 + 干净机器安装/卸载验收」
> CI 内自动执行部分：`.github/workflows/release.yml` 的 `publish-updates` job（资产数量 + 签名文件格式校验）
> 本清单覆盖 CI 无法自动完成的**本地/真机验收**与**哈希比对**。

## 一、发布回读验证（每次发版执行）

### 1.1 资产完整性（CI 已自动，此处复核）
```bash
gh release view v<版本> --repo ReSerendipity/SpiritPal --json assets -q '.assets[].name'
```
期望至少包含（Windows 必含；Linux 按构建矩阵；**macOS 不构建**——2026-09-10 用户指示：模型必须 N 卡，不支持苹果电脑）：
- `SpiritPal_<版本>_x64-setup.exe` 及 `.sig` 签名文件（增量更新入口，**缺失即发布失败**）
- `.AppImage` / `.deb` 等 Linux 产物及对应 `.sig`

### 1.2 本地产物哈希比对（防上传损坏/篡改）
```powershell
# 下载 release 资产后与本地产物（artifacts/ 或 src-tauri/target/release/bundle/）比对
gh release download v<版本> --repo ReSerendipity/SpiritPal --pattern "*setup.exe" --dir $env:TEMP\relcheck
Get-FileHash $env:TEMP\relcheck\*.exe -Algorithm SHA256
Get-FileHash artifacts\*.exe -Algorithm SHA256   # 本地产物
# 两处哈希必须一致
```
> **2026-09-11 实测记录**：远端 setup.exe SHA256 `45604ad2…cdbff`（23,274,704 B）vs 本地 bundle `e6416f98…b3c7`（23,275,817 B）**不一致**（差 1113 B）——NSIS 含时间戳/构建元数据，本地与 CI 非可复现构建，属构建环境差异，**非篡改证据**。**更强验证（已通过）**：官方 minisign 0.12 + tauri.conf.json 内置公钥对 release 资产验签 → `Signature and comment signature verified`，trusted comment 绑定文件名 `SpiritPal_0.1.0_x64-setup.exe`；且 `updates.json` 内嵌 signature 与 release `.sig` 完全一致。

### 1.3 updates.json 可达性
```bash
curl -sI https://raw.githubusercontent.com/ReSerendipity/SpiritPal/main/updates.json
# 期望 HTTP 200；内容 version 与 tag 一致、platforms 含 windows-x86_64 与 linux-x86_64 且均有 signature
```

## 二、干净机器验收（Windows 真机，每版本抽测）

> 在**无 SpiritPal 历史安装**的机器/虚拟机执行，或先彻底卸载旧版（见 2.4 无残留检查）。

### 2.1 安装
1. 复制安装包到干净机器，双击 `SpiritPal_<版本>_x64-setup.exe`
2. SmartScreen 弹「已保护你的电脑」→ **更多信息 → 仍然运行**（无签名正常现象，勿伪造证书）
3. 安装向导完成，桌面/开始菜单出现 SpiritPal 图标
4. 安装目录存在：`%LOCALAPPDATA%\SpiritPal\`（或用户选择目录），内含 `SpiritPal.exe`

### 2.2 首次启动
1. 双击启动 → 宠物窗口出现，托盘图标出现
2. 托盘菜单：显示宠物 / 隐藏宠物 / 专注模式 / 番茄钟 / 切换形态 / 打开聊天 / **设置** / **检查更新** / 退出
3. 设置 → 关于：显示**动态读取的真实版本号**（与安装包版本一致，非硬编码旧值）
4. 设置 → 关于 → **检查更新**：弹窗显示「正在检查更新」→ 有新版则显示版本与更新说明；无新版则提示「已是最新版本」；断网时显示失败原因（不静默）
5. 托盘 → 检查更新：同样触发弹窗

### 2.3 更新流程（有新版时）
1. 点击「立即更新」→ 显示下载进度 → 校验 → 安装 → 应用自动重启
2. 重启后版本号为新版；关于页版本号同步更新
3. 若 60 秒内连续崩溃（人为制造）：第 1-3 次自动重启，第 4 次停止（防循环），日志目录存在 `crash_*.log` 与 `crash_restart.json`

### 2.4 卸载无残留
1. 控制面板/设置 → 卸载 SpiritPal
2. 检查残留（期望全部清理或仅保留用户数据目录，记录到验收结论）：
   - `%LOCALAPPDATA%\SpiritPal\`（卸载程序通常保留用户数据——需确认策略并记录）
   - 开始菜单快捷方式、注册表 `HKCU\Software\SpiritPal*` / 卸载项
   - 托盘图标消失、无 SpiritPal.exe 进程

## 三、验收记录

（2026-11-04 拆分自 10 列表，内容未改）

**验收执行结果**（安装 / 启动 / 检查更新 / 更新）：

| 版本 | 日期 | 验收人/方式 | 安装 | 启动 | 检查更新 | 更新 |
|---|---|---|---|---|---|---|
| v0.1.0 | 2026-09-10 | AI 本机（模拟干净环境） | 见《执行对照表》P1-1 记录 | | | |
| v0.1.0 | 2026-09-11 | AI 本机命令行（RTX 5070 机） | ✅ 静默安装至 `C:\Program Files\SpiritPal`（注册表 0.1.0） | ✅ 启动窗口正常、48.8 MB、10 s 稳定 | ⚠️ 需人工（GUI 自动化无管理员权限；签名链已独立验证） | 未测（无新版） |
| v0.1.0 | 2026-09-11（交接任务第二轮：GUI 驱动） | AI 本机 GUI + DevTools（RTX 5070 机） | — | ✅ 启动/窗口正常 | ✅ **GUI 实测通过**：设置→关于页动态版本=0.1.0；「检查更新」弹窗状态机「正在检查更新」→「已是最新版本」（截图留存）；失败原因弹窗可见不静默（本轮实测到 2 类失败提示） | 未测（无新版） |

**残留清理、哈希与结论**：

| 版本 | 日期 | 验收人/方式 | 卸载无残留 | 哈希比对 | 结论 |
|---|---|---|---|---|---|
| v0.1.0 | 2026-09-10 | AI 本机（模拟干净环境） | | | |
| v0.1.0 | 2026-09-11 | AI 本机命令行（RTX 5070 机） | ✅ 目录+注册表清理，无残留 | ⚠️ 哈希不一致（构建环境差异，非篡改）；✅ minisign 验签通过 | 通过（2.1/2.2/2.4；2.3 无新版，GUI 项待人工） |
| v0.1.0 | 2026-09-11（交接任务第二轮：GUI 驱动） | AI 本机 GUI + DevTools（RTX 5070 机） | — | — | 通过（详细证据/环境说明/ACL 修复见执行对照表 8.9；托盘原生菜单未逐一点击，其事件与设置页共用同一处理器） |

> 说明：本仓库无专门测试机，真机验收由所有者或 CI 化 E2E 补充；AI 侧完成「卸载残留检查 + 版本动态读取 + 更新链路单测」等本机可执行部分，并在此表留痕。

---

## 四、性能验证（本地 N 卡机器执行，2026-09-10 起）

> 2026-09-10 用户指示：模型必须 N 卡。冷启动/内存/FPS 性能门禁依赖 N 卡 GPU 与交互桌面，
> GitHub CI runner 无 GPU（此前 Windows cold-start exit 1 / Ubuntu FPS exit 2 即此根因），
> 故 CI 仅保留无需 GPU 的门禁（包大小 + 基线回归只读，release.yml `Package Size & Baseline Gate` job）；
> `ci.yml` 的 `perf-baseline` 仅保留为 `workflow_dispatch` 手动 job，结果不阻断发布；
> 以下 GPU 相关项改为**发布者本地 N 卡机器**人工执行并记录。
> **2026-09-11 已在本机完成首次实测**（NVIDIA RTX 5070 12GB，驱动 610.88，release 产物 spiritpal-app.exe），结果见下表。

| 项 | 命令 | 阈值（PRD v0.2） | 2026-09-11 实测（RTX 5070） | 记录位置 |
|---|---|---|---|---|
| 冷启动 | `pnpm perf:cold-start`（release 产物，设 `SPIRITPAL_EXE`） | < 2 s | **1071 ms ✅** | 本表 |
| 内存占用 | `pnpm perf:memory` | < 80 MB | **51.0 MB ✅**（3 次采样稳定） | 本表 |
| Live2D FPS | `pnpm perf:fps`（需 `npx playwright install chromium`） | ≥ 30 fps | **59.4 fps ✅**（Ticker 60.2，WebGL 走 N 卡） | 本表 |
| 模型切换延迟（渲染层） | `pnpm perf:model-switch`（SPIRITPAL_PERF_GPU=1） | < 500 ms | **热切换中位数 42.3 ms ✅（2026-09-11 真实测量，替代旧模拟值 301 ms）**：与 Live2DRenderer 相同的 destroy→Application 重建→Live2DModel.from→addChild→首帧（2 rAF），pixi 7.4.3 + pixi-live2d-display 0.4.0/cubism4 + 真实 Cubism4 模型（椿/Firefly），N 卡 GPU，n=10（冷 164.6 ms，最大 339.8 ms）；swiftshader 同口径 489.5 ms 仅参考 | perf/results/model-switch.json（不入库） |
| 角色切换延迟（应用内 GUI 端到端） | DevTools 控制台经真实 DOM React 事件链（右键面板→切换角色→角色行） | < 500 ms | **热切换中位数 351.2 ms ✅（n=8，343.5–387.5 ms；冷 341 ms，2026-09-11）**：含应用设计的 300ms 淡出/淡入 + store 切换 + 精灵图交换/decode | perf/results/model-switch-gui.json（不入库） |
| 基线回归 | `pnpm perf:baseline`（CI 只读版：`node perf/baseline-trend.mjs --read-only`） | 劣化 >20% 即失败 | ✅ 无性能回归（基线 2026-09-04） | CI 自动 + 本地 |

发布前在 N 卡机器跑上述项并记录结果；任一项超阈值需修复后才可发版（T-08 门禁的本地等价物）。
实测记录已由 AI 于 2026-09-11 在本机完成（结果 JSON 存 perf/results/，按 .gitignore 不入库）。

## 五、标签命名约定：发布标签 vs 检查点标签（2026-10-17 立，Better Harness finding `checkpoint-tags-share-the-release-tag-namespace`）

**为什么需要这一节**：`.github/workflows/release.yml`、`sbom.yml`、`verify-release-version.yml` 都以
`on.push.tags: 'v*'` 为触发条件。而本仓在用的**协议检查点标签**恰好也是 `v` 前缀，两个命名空间相撞。

实测取证（2026-10-17，全部只读）：

| 事实 | 数值 |
| --- | --- |
| 本地标签总数 | 19 |
| 其中匹配 `v*` | 14 —— 除 `v0.1.0` 外全为检查点：`v29-p1-1` … `v29-p1-12`、`v29-wb-start`（13 枚） |
| 检查点标签与 main 的关系 | `git merge-base --is-ancestor v29-p1-1 origin/main` → **非祖先**；`git branch -a --contains` 只命中 `salvage/other-agent-frontend-p1` |
| 远端 `refs/tags` 实有 | 6 枚：`v0.1.0` + 5 枚 `rollback/*`（`rollback/after-p0-20260910` 等）——**13 枚 `v29-*` 从未推送**，该坑尚未踩到 |
| 远端 releases | 仅 `v0.1.0` |

**约定（自本日起）**：

1. **发布标签** = `v<package.json 的 version>`，必须与之逐字一致（第 4 处版本真相）。
2. **协议检查点 / 回滚锚一类非发版标签一律使用不匹配 `v*` 的前缀**。仓内已有现成先例：`rollback/*`（5 枚已在远端）；新增检查点建议用 `checkpoint/*`，例如 `checkpoint/p1-6`。
3. 机器拦截已就位：`release.yml` 的 `Verify release tag matches package version` 步骤在**任何 release 创建/上传动作之前**判定「tag == v<package.json version>」，不一致即 `exit 1`。它与独立的 `verify-release-version.yml` 同口径——后者是独立 workflow，跨 workflow 无法 `needs` 阻断发布，所以发布链自证一次。

**明确未采纳的两个方案与理由**（避免下一个人重新踩）：

- 不改三个 workflow 的 `on.push.tags` 匹配式：收紧模式有可能连带挡住未来真正的发版标签形态，属更大的面。
- 不重写本地那 13 枚 `v29-*` 标签：它们是历史检查点证据（承载 `salvage/*` 分支上的提交），改名/删除会破坏既有证据链；而它们从未进入远端，不构成现实风险。
