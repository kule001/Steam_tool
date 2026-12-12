'use strict'
/**
 * 游戏名的判断与规范化 —— browse.js / genres.js / covers.js 共用。
 *
 * 这些规则之前散在三个模块里，改一处要记得改三处，容易漏（实际就漏过）。
 */

/** 名字规范化：去掉 ®™© 这类符号、压缩空白、转小写 */
function normName(s) {
  return String(s || '')
    .replace(/[®™©℠]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

/**
 * 明显是 DLC / 皮肤 / 礼包 / 工具 / 原声带的条目。
 * 用于两处：① 「全部游戏」按 AppID 倒序时滤掉满屏皮肤包；② 反查内置清单时别匹配到衍生作。
 */
const DLC_OR_DERIVATIVE =
  /皮肤|套装|礼包|通行证|扩展包|合约|拓展包|升级包|豪华版|终极版|典藏版|典藏|豪华组合|季票|点数|金币|原声|壁纸|头像|表情|涂装|合集|组合包|内容包|补充包|角色包|解锁|专属|story mode|soundtrack|artwork|artbook|\bdemo\b|\bdlc\b|\bpack\b|map pack|dedicated|\bserver\b|\btools?\b|\bbeta\b|\btest\b|trial|season pass|bundle|expansion|add-?on|\bost\b|\btheme\b|wallpaper|\beditor\b|\bsdk\b|benchmark|\bguide\b|manual|poster|avatar|profile|\bmovie\b|trailer|legends|dungeons|\bkey\b|pre-?purchase|deluxe edition content|deluxe edition key|consumable|playtest|\bpass\b|booster|cosmetic|outfit|sticker|emote|credits/i

/** 是不是 DLC / 衍生作 / 工具 */
function isDlcOrDerivative(name) {
  return DLC_OR_DERIVATIVE.test(String(name || ''))
}

/**
 * 「疑似某个已知游戏的衍生条目」——针对「月圆之夜-红爪套」「魔法工艺-机械之城」这类
 * 名字里没有任何 DLC 关键词、但其实是 DLC 的条目。
 *
 * 判据：名字形如「A-B」/「A：B」/「A — B」，且 A 本身是索引里存在的游戏名。
 * 实测这种规则能抓住上面那几个，又不会误伤「极限战场(EC:C REDLINE)」这类本体。
 *
 * @param {string} name 待判断的名字
 * @param {Set<string>} knownNames 规范化后的已存在游戏名集合
 */
function isChildOfKnownGame(name, knownNames) {
  if (!knownNames || !knownNames.size) return false
  const n = String(name || '')
  // 只在「短名 + 分隔符 + 后缀」的形态上判断，避免把带冒号的正常标题误伤
  const m = /^(.{2,40}?)s*[-—–:：]s*(.{1,60})$/.exec(n)
  if (!m) return false
  const parent = normName(m[1])
  if (!parent || parent.length < 2) return false
  return knownNames.has(parent)
}

/** 名字开头不是字母/数字/汉字的（`_dive`、`《xxx》` 之类）—— 排序时扔到最后 */
function isJunkName(name) {
  return !/^[a-z0-9一-龥]/i.test(String(name || '').trim())
}

/** 名字首字符归类（字母导航用）：A-Z / # / 中 / · */
function nameKey(name) {
  const c = String(name || '').trim()[0] || ''
  if (/[a-z]/i.test(c)) return c.toUpperCase()
  if (/[0-9]/.test(c)) return '#'
  if (/[一-龥]/.test(c)) return '中'
  return '·'
}

module.exports = { normName, isDlcOrDerivative, isChildOfKnownGame, isJunkName, nameKey, DLC_OR_DERIVATIVE }
