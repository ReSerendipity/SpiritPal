#!/usr/bin/env python3
"""依赖安全基线门禁（棘轮：只降不升）。

背景
----
dependency-vuln-scan job 每次 push / PR 都会运行，但三个审计步骤分别是
`pnpm audit ... || true`、`cargo audit || true`、osv-scanner `continue-on-error: true`，
因此无论扫出多少漏洞，commit 状态永远是绿的——结果只进 artifact，没人看。

本脚本把"报告生成"与"门禁判定"分离：
  * 报告步骤照旧生成 JSON（允许审计工具自身非零退出）
  * 本脚本读取报告并与 `.ci/security_baseline.json` 比对：
      - 任一指标高于基线 → 失败（exit 1）
      - 低于基线 → 通过并提示回写基线（棘轮自动收紧）
      - 基线缺失或报告结构异常 → 失败，绝不"首次自动放行"

当前基线说明（.ci/security_baseline.json）
------------------------------------
npm_critical=0 / npm_high=0：历史高点（gh-pages 经 pixi-live2d-display 引入、
protobufjs）已由上游修复，2026-09-20 按棘轮约定回写收紧到实测值 0。
cargo_vulns=0（2026-12-14 由 4 收紧；沿革 1 → 7（#132 接受）→ 4（zip 升级）→ 0）。
  2026-12-07 schedule 实测 11 条，**不是同一批旧债变多**，而是 2026-10-17 之后新出的
  通告命中了锁内既有版本；逐条按最小版本升级修掉（只动 Cargo.lock，不动 Cargo.toml 约束）：
    - cookie 0.18.1 → 0.18.3            RUSTSEC-2026-0594（fork 后私有 cookie nonce 重用）
    - serde_json 1.0.150 → 1.0.157      RUSTSEC-2026-0649 / 0650 / 0659
    - url 2.5.8 → 2.5.9（连带 form_urlencoded 1.2.2 → 1.2.3）RUSTSEC-2026-0592
    - zip 9.0.4 → 9.0.5                 RUSTSEC-2026-0548
    - tauri-plugin-updater 2.13.3 → 2.14.1：上游改用 zip 9，锁内 zip 4.6.1 及其 6 条
      通告（RUSTSEC-2026-0367 / 0368 / 0369 / 0429 / 0545 / 0548）整块移出依赖图。
      ⚠️ 本节此前「tauri-plugin-updater 稳定版仍钉 zip 4.x、本仓无法单方面修复」的判断
      已随 2.14.1 失效；重评条件（等待上游 / 弃用 updater 插件）不再适用。
  升级后 `cargo audit`（rustsec DB 2026-12-11）实测 vulnerabilities=0，且
  `cargo check --workspace --all-targets` 通过。warnings 口径不变（unmaintained 5 /
  unsound 3 / yanked 2；cargo-audit 把这三类放进 warnings 而非 vulnerabilities，
  不计入 cargo_vulns）。
  基线取 0 即「升级后的真实读数」，不是放宽阈值：0 是本指标的下界，此后任何一条
  新通告都会让门禁变红。

  2027-01-01 复核（CI run 52787077041 / 2026-12-30 报 cargo_vulns 0 -> 2）：
  RustSec DB 2027-01-01 实测同锁文件已变 3 条——RUSTSEC-2026-0740 / RUSTSEC-2026-0752
  （zbus 5.19.1 → 5.19.3，连带 zbus_macros 5.19.1 → 5.19.3）与 RUSTSEC-2026-0741
  （zvariant 5.15.1 → 5.15.3，连带 zvariant_utils 4.2.0 → 4.2.2）；只动 Cargo.lock，
  升级后 `cargo audit` vulnerabilities=0，`cargo check --locked --all-targets` rc=0；
  本脚本本地模拟（升级后报告 rc=0 PASS / 升级前报告 rc=1，0 -> 3）。

基线入库后，**新增**任何高危漏洞都会让 CI 变红。

用法
----
    python scripts/security_gate.py                    # 校验模式（CI 用）
    python scripts/security_gate.py --update-baseline  # 回写基线（人工确认后用）
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from typing import Any

BASELINE_PATH = os.path.join(".ci", "security_baseline.json")
PNPM_REPORT = "pnpm-audit.json"
CARGO_REPORT = "cargo-audit.json"

# 只有这三项参与门禁；moderate/low 与 cargo 的 unmaintained 警告仅打印。
GATED_METRICS = ("npm_critical", "npm_high", "cargo_vulns")


def _load_json(path: str) -> Any | None:
    if not os.path.exists(path):
        return None
    try:
        with open(path, encoding="utf-8") as fh:
            return json.load(fh)
    except (OSError, ValueError) as exc:
        print(f"[FAIL] 无法解析 {path}: {exc}")
        print("       报告损坏等同于门禁失明，拒绝放行。")
        sys.exit(1)


def count_pnpm(report: Any | None) -> dict[str, int]:
    """统计 pnpm audit 各级别漏洞数。

    pnpm 10 的 JSON 中 `vulnerabilities` 扁平映射常为空，权威计数在
    `metadata.vulnerabilities`。两种都兼容。
    """
    if report is None:
        print(f"[FAIL] 缺少 {PNPM_REPORT} —— pnpm audit 未成功生成报告，门禁拒绝放行。")
        sys.exit(1)

    counts = {"critical": 0, "high": 0, "moderate": 0, "low": 0, "info": 0}

    meta = (report.get("metadata") or {}).get("vulnerabilities")
    if isinstance(meta, dict):
        for key in counts:
            counts[key] = int(meta.get(key, 0) or 0)
        return counts

    flat = report.get("vulnerabilities") or {}
    if isinstance(flat, dict):
        for item in flat.values():
            if isinstance(item, dict):
                sev = (item.get("severity") or "").lower()
                if sev in counts:
                    counts[sev] += 1
        return counts

    print(f"[FAIL] {PNPM_REPORT} 结构异常（既无 metadata.vulnerabilities 也无 vulnerabilities）。")
    print("       pnpm audit 很可能执行失败（常见于镜像源不支持 audit 端点），")
    print("       漏洞数不可信，门禁拒绝放行。")
    sys.exit(1)


def count_cargo(report: Any | None) -> tuple[int, int]:
    """返回 (漏洞数, 警告数)。"""
    if report is None:
        print(f"[FAIL] 缺少 {CARGO_REPORT} —— cargo audit 未成功生成报告，门禁拒绝放行。")
        sys.exit(1)

    vulns = report.get("vulnerabilities")
    if not isinstance(vulns, dict):
        print(f"[FAIL] {CARGO_REPORT} 结构异常（缺少 vulnerabilities 字段）。")
        print("       cargo audit 很可能执行失败，漏洞数不可信，门禁拒绝放行。")
        sys.exit(1)

    if isinstance(vulns.get("list"), list):
        vcount = len(vulns["list"])
    else:
        vcount = int(vulns.get("count", 0) or 0)

    warns = report.get("warnings") or {}
    if isinstance(warns.get("list"), list):
        wcount = len(warns["list"])
    else:
        wcount = int(warns.get("count", 0) or 0)
    return vcount, wcount


def load_baseline() -> dict[str, int]:
    if not os.path.exists(BASELINE_PATH):
        print(f"[FAIL] 缺少基线文件 {BASELINE_PATH}。")
        print("       基线必须人工确认后入库，本门禁不做首次自动放行（否则仍是假绿）。")
        print("       生成方式：python scripts/security_gate.py --update-baseline")
        sys.exit(1)
    data = _load_json(BASELINE_PATH)
    if not isinstance(data, dict):
        print(f"[FAIL] 基线文件 {BASELINE_PATH} 格式非法（应为 JSON 对象）。")
        sys.exit(1)
    return {k: int(data.get(k, 0) or 0) for k in GATED_METRICS}


def main() -> int:
    parser = argparse.ArgumentParser(description="依赖安全基线门禁")
    parser.add_argument(
        "--update-baseline",
        action="store_true",
        help="用当前扫描结果回写 .ci/security_baseline.json",
    )
    args = parser.parse_args()

    pnpm_counts = count_pnpm(_load_json(PNPM_REPORT))
    cargo_vulns, cargo_warns = count_cargo(_load_json(CARGO_REPORT))

    current = {
        "npm_critical": pnpm_counts["critical"],
        "npm_high": pnpm_counts["high"],
        "cargo_vulns": cargo_vulns,
    }

    print("=== 依赖安全扫描结果 ===")
    print(
        "  pnpm audit : "
        f"critical={pnpm_counts['critical']} high={pnpm_counts['high']} "
        f"moderate={pnpm_counts['moderate']} low={pnpm_counts['low']}"
    )
    print(f"  cargo audit: vulnerabilities={cargo_vulns} warnings={cargo_warns}")

    if args.update_baseline:
        os.makedirs(os.path.dirname(BASELINE_PATH) or ".", exist_ok=True)
        with open(BASELINE_PATH, "w", encoding="utf-8") as fh:
            json.dump(current, fh, indent=2, ensure_ascii=False)
            fh.write("\n")
        print(f"[OK] 基线已回写 {BASELINE_PATH}: {current}")
        return 0

    baseline = load_baseline()
    print(f"=== 基线 {BASELINE_PATH}: {baseline} ===")

    regressions, improvements = [], []
    for metric in GATED_METRICS:
        now, base = current[metric], baseline[metric]
        if now > base:
            regressions.append(f"{metric}: {base} -> {now} (+{now - base})")
        elif now < base:
            improvements.append(f"{metric}: {base} -> {now} (-{base - now})")

    if regressions:
        print("[FAIL] 依赖安全债务上升，棘轮门禁拒绝放行：")
        for item in regressions:
            print(f"      - {item}")
        print("      若确为可接受风险，请人工复核后回写基线：")
        print("          python scripts/security_gate.py --update-baseline")
        return 1

    if improvements:
        print("[PASS] 安全债务下降，建议回写基线以收紧棘轮：")
        for item in improvements:
            print(f"      - {item}")
        print("          python scripts/security_gate.py --update-baseline")

    print("[PASS] 依赖安全基线门禁通过。")
    return 0


if __name__ == "__main__":
    sys.exit(main())
