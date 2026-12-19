/**
 * Turns keywords and a free-text brief into a coherent set of design resources.
 *
 * Mood is the first design decision in the pipeline: it narrows the palette, typeface and pictogram
 * candidates before anything is drawn, and it supplies the engine weights. Matching is substring
 * based in both directions so `fintech` matches a rule keyed on `fin`, and `wg` matches `wg`.
 *
 * Every decision is explainable: {@link MoodMatch.notes} carries the reasons through to the concept
 * output.
 */

import { MOODS, fallbackMood } from './brain/index'
import type { MoodMatch, MoodRule } from './types'

/**
 * Chinese design terms mapped to the English keywords the mood rules already declare.
 *
 * Brand names and briefs written in Chinese are common, while the curated mood vocabulary is English.
 * Expanding a Han token that contains one of these terms lets a Chinese brief steer the same mood
 * without duplicating every synonym into the JSON brain or changing scores for Latin requests.
 */
const CHINESE_MOOD_ALIASES: readonly (readonly [string, readonly string[]])[] = [
  ['极简', ['minimal']],
  ['简约', ['minimal']],
  ['简洁', ['minimal']],
  ['编辑', ['editorial']],
  ['出版', ['editorial']],
  ['杂志', ['editorial']],
  ['印刷', ['editorial']],
  ['软件', ['software']],
  ['平台', ['software']],
  ['应用', ['software']],
  ['开发', ['developer']],
  ['代码', ['developer']],
  ['程序', ['developer']],
  ['网络', ['infrastructure', 'network']],
  ['数据', ['data']],
  ['智能', ['ai', 'automation']],
  ['人工智能', ['ai', 'machine-learning']],
  ['安全', ['security']],
  ['隐私', ['privacy']],
  ['金融', ['fintech']],
  ['支付', ['fintech']],
  ['银行', ['banking']],
  ['投资', ['investment']],
  ['企业', ['enterprise']],
  ['咨询', ['consulting']],
  ['咖啡', ['coffee']],
  ['食品', ['food']],
  ['餐饮', ['food']],
  ['饮品', ['beverage']],
  ['茶', ['tea']],
  ['酒', ['wine']],
  ['手工', ['artisan', 'craft']],
  ['工艺', ['craft']],
  ['自然', ['nature']],
  ['生态', ['ecology']],
  ['环保', ['sustainability']],
  ['农业', ['agriculture']],
  ['海洋', ['marine', 'ocean']],
  ['航海', ['marine', 'nautical']],
  ['旅行', ['travel']],
  ['旅游', ['travel']],
  ['医疗', ['healthcare', 'medical']],
  ['健康', ['wellness']],
  ['健身', ['fitness']],
  ['运动', ['sport']],
  ['物流', ['logistics']],
  ['运输', ['logistics', 'transport']],
  ['航空', ['aerospace', 'aviation']],
  ['航天', ['aerospace', 'space']],
  ['建筑', ['construction', 'building']],
  ['制造', ['manufacturing']],
  ['工业', ['industrial']],
  ['工程', ['engineering']],
  ['汽车', ['automotive']],
  ['媒体', ['media']],
  ['视频', ['video']],
  ['音乐', ['music']],
  ['游戏', ['gaming']],
  ['创意', ['creative']],
  ['设计', ['design']],
  ['视觉', ['visual']],
  ['奢华', ['luxury']],
  ['高端', ['premium']],
  ['精品', ['boutique']],
  ['美妆', ['beauty', 'cosmetics']],
  ['美容', ['beauty']],
  ['教育', ['education']],
  ['学习', ['learning']],
  ['公益', ['nonprofit']],
  ['慈善', ['charity']],
  ['抽象', ['abstract']],
  ['几何', ['geometric']],
  ['生成', ['generative']],
  ['童趣', ['playful']],
  ['博客', ['media', 'content']],
]

/** Expands Chinese terms inside words into the mood vocabulary, preserving order and uniqueness. */
function withChineseAliases(words: readonly string[]): string[] {
  const found: string[] = []
  const seen = new Set<string>()
  for (const word of words) {
    if (seen.has(word)) {
      continue
    }
    seen.add(word)
    found.push(word)
  }
  for (const [term, aliases] of CHINESE_MOOD_ALIASES) {
    if (!words.some(word => word.includes(term))) {
      continue
    }
    for (const alias of aliases) {
      if (!seen.has(alias)) {
        seen.add(alias)
        found.push(alias)
      }
    }
  }
  return found
}

/** Longest brief considered. Longer text is truncated so pathological input cannot stall the scan. */
const MAX_BRIEF = 400

/** Maximum number of distinct words considered. */
const MAX_WORDS = 64

/**
 * Weight of a name-word match relative to an explicit keyword.
 *
 * The name is real evidence, but a reader who typed `tech` on a coffee brand meant the style, not the
 * bean; explicit keywords therefore win a tie. The name still wins when no keyword speaks.
 */
const NAME_WEIGHT = 0.65

/**
 * Extracts lowercase alphanumeric words from a string.
 *
 * @param text - Arbitrary user text.
 * @returns De-duplicated words, in first-seen order.
 */
export function extractWords(text: string): string[] {
  const trimmed = text.slice(0, MAX_BRIEF).toLowerCase()
  const found: string[] = []
  const seen = new Set<string>()
  for (const token of trimmed.split(/[^a-z0-9\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]+/)) {
    if (token.length === 0 || token.length > 32 || seen.has(token)) {
      continue
    }
    seen.add(token)
    found.push(token)
    if (found.length >= MAX_WORDS) {
      break
    }
  }
  return found
}

/**
 * Reports whether a word activates a keyword.
 *
 * Matching is prefix based rather than substring based. Plain substring containment is far too
 * eager at this scale: `sustainable` contains `ai`, `batch` contains `bar`, and `Berlin` contains
 * nothing useful — a keyword list this broad would match almost everything.
 *
 * The three accepted forms are therefore:
 *
 * - exact equality, at any length;
 * - a longer word that *starts with* the keyword, which catches `fintechs` → `fin`;
 * - a longer keyword that *starts with* the word, which catches `wg` → `wg-network`.
 *
 * Prefix matching needs a floor, or a two-letter keyword matches most of the dictionary. Three
 * characters is the shortest prefix that stays specific in practice.
 *
 * @param word - A word from the request.
 * @param keyword - A keyword declared by a mood rule.
 * @returns `true` when the keyword applies.
 */
export function matchesWord(word: string, keyword: string): boolean {
  if (word === keyword) {
    return true
  }
  if (
    /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/.test(word) &&
    /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/.test(keyword)
  ) {
    return (
      word.length >= 2 && keyword.length >= 2 && (word.includes(keyword) || keyword.includes(word))
    )
  }
  if (word.length < 3 || keyword.length < 3) {
    return false
  }
  return word.startsWith(keyword) || keyword.startsWith(word)
}

/**
 * Scores a mood rule against a set of words.
 *
 * Words are de-duplicated first, so repeating a keyword cannot inflate a score, and a word contributes
 * at most its single best match per rule.
 *
 * An exact match scores `1`; a prefix match scores `0.6`. That distinction matters: with flat scoring,
 * a rule that happens to list fewer synonyms outranks a rule whose keyword matches the word outright,
 * purely on list length.
 *
 * @param rule - The mood rule to score.
 * @param words - Normalised words from the request.
 * @returns The match count, `0` when the rule does not apply.
 */
export function scoreMood(rule: MoodRule, words: readonly string[]): number {
  if (rule.keywords.length === 0 || words.length === 0) {
    return 0
  }
  let score = 0
  for (const word of new Set(words)) {
    let best = 0
    for (const keyword of rule.keywords) {
      if (word === keyword) {
        best = Math.max(best, 1)
      } else if (matchesWord(word, keyword)) {
        best = Math.max(best, 0.6)
      }
    }
    score += best
  }
  return score
}

/**
 * Orders two ids without a nested ternary.
 *
 * @param a - First id.
 * @param b - Second id.
 * @returns `-1`, `0` or `1` in ascending code-unit order.
 */
function compareIds(a: string, b: string): number {
  if (a < b) {
    return -1
  }
  return a > b ? 1 : 0
}

/**
 * Matches keywords and a brief against the curated mood rules.
 *
 * Scores are normalised by how many keywords each rule declares, so a broad rule with thirty
 * synonyms does not automatically beat a precise one with three. Ties break on the rule id, which
 * keeps the outcome stable.
 */
export class MoodResolver {
  /**
   * Resolves the mood for a request.
   *
   * @param keywords - Comma or space separated keywords.
   * @param brief - Optional free text; its words are considered too.
   * @param name - Optional brand name. Its words are considered at {@link NAME_WEIGHT}, so a
   *   descriptive name can steer the mood even when no keywords were typed.
   * @returns The winning mood, all scored candidates, the words considered, and human-readable notes.
   */
  resolve(keywords: string, brief = '', name = ''): MoodMatch {
    const keywordWords = withChineseAliases(extractWords(`${keywords} ${brief}`))
    const nameWords = withChineseAliases(extractWords(name))
    const words = [...new Set([...keywordWords, ...nameWords])]
    /** @type {Record<string, number>} */
    const scores: Record<string, number> = {}
    /** @type {MoodRule[]} */
    const candidates: MoodRule[] = []

    for (const mood of MOODS) {
      if (mood.keywords.length === 0) {
        continue
      }
      const raw = scoreMood(mood, keywordWords) + NAME_WEIGHT * scoreMood(mood, nameWords)
      if (raw === 0) {
        continue
      }
      // Normalise so broad rules are not favoured purely for listing more synonyms.
      const normalised = raw / Math.sqrt(mood.keywords.length)
      scores[mood.id] = normalised
      candidates.push(mood)
    }

    // `toSorted` returns a new array; the result has to be kept. Assigning nothing here would leave the
    // candidates in declaration order, which makes "strongest match" mean "first declared" by accident.
    const ranked = candidates.toSorted((a, b) => {
      const delta = (scores[b.id] as number) - (scores[a.id] as number)
      if (delta !== 0) {
        return delta
      }
      return compareIds(a.id, b.id)
    })

    if (ranked.length === 0) {
      const mood = fallbackMood()
      return {
        mood,
        candidates: [],
        scores: {},
        words,
        notes: [
          'No keyword or name word matched a mood rule, so the neutral baseline was used.',
          `Palette pool: ${mood.paletteIds.join(', ')}.`,
        ],
      }
    }

    const winner = ranked[0] as MoodRule
    const matchedKeywords = winner.keywords.filter(keyword =>
      words.some(word => matchesWord(word, keyword))
    )
    const matchedByName = nameWords.filter(word =>
      winner.keywords.some(keyword => matchesWord(word, keyword))
    )

    const notes = [
      `Mood "${winner.id}" matched on ${matchedKeywords.slice(0, 6).join(', ')}.`,
      `Palette pool: ${winner.paletteIds.join(', ')}.`,
      `Typeface pool: ${winner.fontIds.join(', ')}.`,
    ]
    if (matchedByName.length > 0) {
      notes.splice(1, 0, `Name cue: ${matchedByName.slice(0, 4).join(', ')}.`)
    }
    if (ranked.length > 1) {
      const runnerUp = ranked[1] as MoodRule
      notes.push(`Runner-up mood: ${runnerUp.id}.`)
    }

    return { mood: winner, candidates: ranked, scores, words, notes }
  }
}

/** Shared resolver instance; the class holds no state. */
export const moodResolver = new MoodResolver()
