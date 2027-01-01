# Add project specific ProGuard rules here.
# You can control the set of applied configuration files using the
# proguardFiles setting in build.gradle.
#
# For more details, see
#   http://developer.android.com/guide/developing/tools/proguard.html

# If your project uses WebView with JS, uncomment the following
# and specify the fully qualified class name to the JavaScript interface
# class:
#-keepclassmembers class fqcn.of.javascript.interface.for.webview {
#   public *;
#}

# Uncomment this to preserve the line number information for
# debugging stack traces.
#-keepattributes SourceFile,LineNumberTable

# If you keep the line number information, uncomment this to
# hide the original source file name.
#-renamesourcefileattribute SourceFile

# ===== SpiritPal 内嵌 MNN 引擎（端侧 ondevice）=====
# SpiritPalOnDevice.kt 的 native 方法由 Rust(.so) 经 JNI 按类名链接，
# 混淆重命名会破坏链接 → 必须 keep。见 ondevice-embed-plan.md §3.3。
-keep class com.alibaba.mnnllm.android.SpiritPalOnDevice { *; }
# MNN 引擎包（vendored，见 §3.2）整体 keep，防其内部反射/序列化被 shrink/重命名破坏。
-keep class com.alibaba.mnnllm.android.** { *; }

# ===== 端侧图像（Qwen-Image-2.1，libQwenImage21）=====
# QwenImage21 的 native* 方法由 libqwenimage21_jni.so 按「类名+方法名」链接；
# ProgressListener.onProgress 由 native 层经 GetMethodID 回调（见 AAR 的 qwenimage21_jni.cpp）
# → 两者都不可被 R8 改名/删除，否则真机触发图像功能时 NoSuchMethodError / UnsatisfiedLinkError。
# ⚠️ AAR 自带 consumerProguardFiles 含完全相同的规则，但本仓**不把 AAR 作为 Gradle 依赖**
#    （只解包其 .so 与 classes.jar，见 scripts/fetch_qwen_image_engine.py），
#    故该规则不会自动应用，必须在此显式声明。
# 清单登记见 scripts/verify_android_jni_keeps.py 的 REQUIRED；背景见 local/agents/GOTCHAS.md。
-keep class com.scsonic.qwenimage21.** { *; }

# SpiritPal 自己的图像桥：Rust 经 JNI 调 loadModel / generate / release / missingFiles
# （Kotlin 侧**无调用者** → R8 会当 unused 整方法删除）；native* 回调需保持类名与方法名
# 以匹配 libspiritpal_lib.so 里的 JNI 符号名。见 src-tauri/src/ondevice/image.rs。
-keep class com.spiritpal.desktop_pet.QwenImageBridge { *; }

# ===== wry 0.57.1 经 JNI 反射调用的 WryActivity / RustWebView 方法 =====
# 这些方法是 wry 的 Rust 侧经 JNI 按名字/签名调用的（如 android_setup() 调
# activity.getId() "()I"）。R8 在 release 中会把“仅反射可达”的方法当作 unused
# 删除，导致真机启动即 SIGABRT/NoSuchMethodError 崩溃。
# wry 自带的 proguard-wry.pro 从未被接入本构建（本仓 release 只引用 user-owned 的
# proguard-rules.pro，见 build.gradle 的 proguardFiles），故在此显式 keep。
# 模板来源：wry-0.57.1/src/android/kotlin/proguard-wry.pro
# ⚠️ 2026-11-02 真机复现补记：上一轮 JNI keep 审计（随 wry 0.57.1 升级）**漏掉了 int getId() 与
#    java.lang.String getVersion()** 两项，release 包在真机启动即崩，且是两步踩出来的：
#    ① 先崩 `NoSuchMethodError: ...MainActivity;.getId()I`（wry-0.57.1/src/android/mod.rs:120 调它，
#       Kotlin 侧靠 WryActivity.kt 的 `var id: Int = 0` 生成）；
#    ② 补 getId 后继续崩 `...getVersion()Ljava/lang/String;`（main_pipe.rs:387 在
#       WebViewMessage::GetWebViewVersion 分支调它，触发源是 tauri-runtime-wry 启动期的
#       `webview_runtime_installed: wry::webview_version().is_ok()`；Kotlin 侧由 WryActivity.kt 的
#       `val version: String` 属性生成 getter）。
#    两者都是「源码里有、Java/Kotlin 侧无调用者、只有 Rust 经 JNI 反射可达」→ R8 当 unused 删除。
#    wry 官方 src/android/kotlin/proguard-wry.pro 两项都仍列着，属上一轮审计时的漏抄。
-keep class com.spiritpal.desktop_pet.* {
  native <methods>;
}

-keep class com.spiritpal.desktop_pet.WryActivity {
  public <init>(...);
  void setWebView(com.spiritpal.desktop_pet.RustWebView);
  java.lang.Class getAppClass(...);
  int startActivity(...);
  # 2026-12-14 补：wry-0.57.1/src/android/mod.rs 仍以 JNI 名调 getId "()I" 与
  # getVersion "()Ljava/lang/String;"（Kotlin 侧由 WryActivity.kt 的 var id / val version 生成）；
  # 两者 Java/Kotlin 侧无调用者，R8 会当 unused 删除 → 真机 NoSuchMethodError。
  # 本仓 scripts/check_android_proguard_keeps.py 的 REQUIRED 表早已收录，此处此前漏配。
  int getId();
  java.lang.String getVersion();
}

-keep class com.spiritpal.desktop_pet.Ipc {
  public <init>(...);
  @android.webkit.JavascriptInterface public <methods>;
}

-keep class com.spiritpal.desktop_pet.RustWebView {
  public <init>(...);
  void loadUrlMainThread(...);
  void loadHTMLMainThread(...);
  void evalScript(...);
  # ↓ wry 官方 proguard-wry.pro 漏列的两个「仅 JNI 可达」方法（本项目实测在 release
  #   DEX 中确已被 R8 删除）：clearAllBrowsingData() 由 main_pipe.rs:443 调、
  #   getCookies(String) 由 main_pipe.rs:464 调。触发路径为 wry 的
  #   WebViewMessage::ClearAllBrowsingData / ::GetCookies（tauri 侧对应
  #   clear_all_browsing_data() / cookies()）。虽当前功能未走到，但一旦调用即崩，
  #   故一并 keep。见 local/agents/GOTCHAS.md #122。
  void clearAllBrowsingData();
  java.lang.String getCookies(java.lang.String);
}

-keep class com.spiritpal.desktop_pet.RustWebChromeClient,com.spiritpal.desktop_pet.RustWebViewClient {
  public <init>(...);
}

# ===== Tauri TauriActivity.getPluginManager()（JNI 调用，必须 keep）=====
# tauri 的 Rust 侧（tauri-2.11.5/src/plugin/mobile.rs、src/manager/webview.rs）
# 以 JNI 名字 "getPluginManager" + 签名 "()Lapp/tauri/plugin/PluginManager;"
# 调用 activity 上的该方法（声明在生成的 TauriActivity 里，MainActivity 继承）。
# R8 看不到任何 Java/Kotlin 调用者 → release 会把整方法当 unused 删除
# → 真机启动即 java.lang.NoSuchMethodError（与上面的 wry getId() 同类故障）。
# 官方规则本应由 tauri 的 build.rs 生成到 app/proguard-tauri.pro，但本仓构建链不设置
# TAURI_ANDROID_PROJECT_PATH、该文件从不生成（2026-11-02 起 build.gradle 也不再引用它，
# 消除「引用不存在的规则文件 → AGP 静默少应用一份规则」），故规则改为在此显式声明
# （user-owned、始终被引用、不被 tauri 覆盖）。见 local/agents/GOTCHAS.md #122。
-keep class com.spiritpal.desktop_pet.TauriActivity {
  public app.tauri.plugin.PluginManager getPluginManager();
}
