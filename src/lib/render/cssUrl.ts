/**
 * CSS url() 值安全拼接
 *
 * 背景（2026-09-13 内部浏览器全量切换检测发现）：
 * `backgroundImage: \`url(${path})\`` 这种**无引号**写法在 CSS 规范里是 url-token，
 * 不允许包含空白字符。一旦资源路径带空格（shimeji 素材普遍如此，如
 * `/pets/shimeji/Hu Tao.png`），整条 `background-image` 声明会被 CSSOM 判为非法并
 * **静默丢弃**（计算值 `none`、零报错），表现为「切换宠物后角色完全不可见」。
 * 同理，Windows 绝对路径里的 `\` 在无引号 url() 中会被当作 CSS 转义符吃掉。
 *
 * 因此所有拼进 CSS 的资源路径必须经本函数处理：
 * 1. 空路径 → `none`（保持声明合法，避免再次出现「属性整个消失」的静默失败）
 * 2. 未编码路径 → `encodeURI`（空格 → `%20`，中文 → `%E4%B8%AD`）
 * 3. 已含 `%XX` 的路径 → 不再编码（避免 `%20` 被二次编码成 `%2520` 而 404）
 * 4. 统一用双引号形式 `url("...")`，并转义内部的 `\` 与 `"`
 */

/** 判断路径是否已经是百分号编码形式（如 `%20` / `%E4%B8%AD`） */
const PERCENT_ENCODED = /%[0-9a-fA-F]{2}/

/**
 * 把资源路径转换为合法的 CSS `url(...)` 值
 * @param path 资源路径（相对路径如 `/pets/shimeji/Hu Tao.png`，或绝对/asset 路径）
 * @returns 可直接赋给 `backgroundImage` 等属性的合法 CSS 值
 */
export function cssUrl(path: string | undefined | null): string {
  if (!path || !path.trim()) return 'none'
  const encoded = PERCENT_ENCODED.test(path) ? path : encodeURI(path)
  return `url("${encoded.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}")`
}

/**
 * 把资源路径转换为可直接放进 `<img src>` 等 URL 属性的字符串（与 cssUrl 同口径）。
 *
 * 背景：`spriteAsset` 等资源路径可能来自 localStorage 里的自定义角色 / 社区包
 * （DOM 文本来源），直接 `src={character.spriteAsset}` 会被 CodeQL
 * `js/xss-through-dom` 判为「DOM text reinterpreted as HTML」。这里统一做
 * 百分号编码净化：
 * 1. 无条件 `encodeURI`：空格 → `%20`、中文 → `%E4...`，其它会破坏 URL 的字符一并转义
 *    （CodeQL 认可的净化节点，数据流在此截断）；
 * 2. 已含 `%XX` 的路径不被二次编码：`encodeURI` 会把 `%` 变成 `%25`，紧接着把
 *    `%25XX`（XX 为两位十六进制）还原回 `%XX`，避免 `%20` → `%2520` 而 404；
 *    该还原只放行两位十六进制转义，不会放回空白 / 引号 / 尖括号等原始字符。
 */
export function assetUrl(path: string): string {
  return encodeURI(path).replace(/%25([0-9a-fA-F]{2})/g, '%$1')
}
