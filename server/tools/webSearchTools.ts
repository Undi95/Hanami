// Outil web_search exposé au modèle — trois moteurs au choix (settings.webSearchEngine) :
// DuckDuckGo (endpoint HTML, sans clé, par défaut), SearXNG (settings.webSearchUrl) ou
// Tavily (settings.tavilyApiKey). Aucune dépendance : fetch natif + un petit parseur
// regex pour le HTML de DuckDuckGo (les deux autres répondent déjà en JSON).
// La liste de l'utilisateur (server/lib/webDoor.ts) s'applique ici aussi : un
// moteur dont l'hôte est bloqué (par son nom ou par l'adresse que ce nom résout)
// n'est pas appelé, ses redirections sont suivies à la main et repassent par la
// liste, et un résultat qui mène à un hôte bloqué n'est pas montré au modèle.
// Chaque recherche est notée au journal, redirections comprises.
import dns from 'node:dns'
import net from 'node:net'
import type { Settings, WebAccessOutcome } from '../../shared/types'
import { currentBlocklist, isAddressBlocked, isHostBlocked, isUrlBlocked, logWebAccess, loggedTarget, scrubText } from '../lib/webDoor'

export const WEB_SEARCH_TOOL_NAMES = ['web_search'] as const

export const webSearchToolDefs: unknown[] = [
  {
    type: 'function',
    function: {
      name: 'web_search',
      description:
        'Search the Web using the configured search engine and return the top results ' +
        '(title, URL, snippet). Use it for any recent, precise or verifiable information you do not know. ' +
        'When the user explicitly asks you to search, look up, or google something, you MUST call this ' +
        'tool — never pretend to search, never role-play doing a search, never invent results. Only ' +
        'report what this tool actually returns.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Search terms' },
          count: { type: 'number', description: 'Desired number of results (default 3, max 5)' },
        },
        required: ['query'],
      },
    },
  },
]

// Filet indépendant du modèle : une intention de recherche EXPLICITE dans le
// message force une vraie recherche (chat.ts), exactement comme /search — un
// modèle qui préfère « jouer » la recherche en roleplay plutôt que d'appeler
// l'outil ne peut plus la contourner. Volontairement strict (verbe d'action +
// contexte web explicite) : une simple mention ne doit PAS déclencher.
const SEARCH_INTENT_PATTERNS: RegExp[] = [
  // FR : « cherche/recherche ... sur le web/internet/net »
  /\b(?:cherch\w*|recherch\w*)\b[^.!?]{0,40}?\bsur\s+(?:le\s+)?(?:web|internet|net)\b/i,
  // FR : « fais(-moi) une recherche (sur le web/internet…) »
  /\bfais(?:ons|-moi)?\s+une\s+recherche\b(?:[^.!?]{0,40}?\bsur\s+(?:le\s+)?(?:web|internet|net)\b)?/i,
  // EN : « search the web/internet/online (for) »
  /\bsearch\w*\b[^.!?]{0,40}?\b(?:the\s+web|the\s+internet|online)\b(?:\s+for)?/i,
  // EN : « (can/could/would) you search (for) » — sans « the web » explicite,
  // le préfixe de requête directe suffit à lever l'ambiguïté (cf. le même
  // traitement pour « google » ci-dessous).
  /\b(?:can|could|would)\s+you\s+search\b(?:[^.!?]{0,40}?\bfor\b)?/i,
  // EN : « look ... up » (look up X, look that up)
  /\blook\w*\s+(?:\w+\s+)?up\b/i,
  // FR/EN : « google » à l'impératif seulement (google-moi/le/la/ça/it/that/the,
  // ou « (can/could) you google ») — jamais sur une simple mention de la marque
  // (« j'ai un compte Google »).
  /\bgoogle[sz]?[- ]?(?:moi|le|la|ça|ca|it|that|this|the)\b/i,
  /\b(?:can|could|would)\s+you\s+google\b|\bpeux(?:-tu|-vous)?\s+google\b/i,
]

/**
 * Détecte une intention de recherche EXPLICITE dans un message utilisateur et
 * en extrait une requête exploitable (la formule déclencheuse retirée, le
 * reste du message gardé tel quel). `null` si aucune intention claire.
 */
export function detectSearchIntent(content: string): string | null {
  for (const re of SEARCH_INTENT_PATTERNS) {
    const m = re.exec(content)
    if (!m) continue
    const query = (content.slice(0, m.index) + ' ' + content.slice(m.index + m[0].length))
      .replace(/^[\s:,.\-–—]+|[\s:,.\-–—]+$/g, '')
      .replace(/\s{2,}/g, ' ')
      .trim()
    return query || content.trim()
  }
  return null
}

const DEFAULT_COUNT = 3
const MAX_COUNT = 5
const TIMEOUT_MS = 8000
const TITLE_MAX = 200
const SNIPPET_MAX = 300

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36'

interface SearchResult {
  title: string
  url: string
  snippet: string
}

function trimTo(s: string, max: number): string {
  return s.length > max ? s.slice(0, max - 1) + '…' : s
}

const ENTITIES: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&#x27;': "'",
  '&nbsp;': ' ',
}

function decodeEntities(s: string): string {
  return s.replace(/&amp;|&lt;|&gt;|&quot;|&#39;|&#x27;|&nbsp;/g, (m) => ENTITIES[m] ?? m)
}

function stripTags(s: string): string {
  return s.replace(/<[^>]+>/g, '')
}

function cleanText(s: string): string {
  return decodeEntities(stripTags(s)).replace(/\s+/g, ' ').trim()
}

/**
 * Résout le lien de redirection DuckDuckGo (//duckduckgo.com/l/?uddg=<url réelle>&…)
 * vers l'URL réelle. searchParams la décode déjà une fois : la décoder une seconde
 * fois changerait l'adresse (un « %2520 » deviendrait une espace).
 */
function resolveDdgUrl(href: string): string {
  try {
    const url = new URL(href.startsWith('//') ? 'https:' + href : href)
    return url.searchParams.get('uddg') || url.toString()
  } catch {
    return href
  }
}

/**
 * L'adresse d'un résultat sous sa forme complète (https://…), ou '' si ce n'est
 * pas une page Web lisible : un résultat n'est jugé par la liste que sous la forme
 * même qui sera montrée au modèle (« //hôte/… » ou « hôte/… » ne passent plus à côté).
 */
export function normalizeResultUrl(raw: string): string {
  const s = raw.trim()
  if (s === '') return ''
  const candidate = s.startsWith('//') ? 'https:' + s : /^[a-z][a-z0-9+.-]*:/i.test(s) ? s : 'https://' + s
  try {
    const u = new URL(candidate)
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : ''
  } catch {
    return ''
  }
}

// Titres et extraits viennent de pages tierces : une seule ligne chacun, sans
// caractère invisible — un titre ne doit pas pouvoir imiter un autre résultat.
const INVISIBLE_OR_SPACE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\s]+/gu

function oneLine(s: string): string {
  return s.replace(INVISIBLE_OR_SPACE, ' ').trim()
}

// Titres et extraits sont émis dans le même ordre par DuckDuckGo : on les
// apparie par indice plutôt que de sur-spécifier un bloc de résultat entier
// (le balisage exact autour d'un résultat varie, ces deux ancres, non).
const TITLE_RE = /<a rel="nofollow" class="result__a" href="([^"]+)">([\s\S]*?)<\/a>/g
const SNIPPET_RE = /<a class="result__snippet"[^>]*>([\s\S]*?)<\/a>/g

function parseDdgHtml(html: string): SearchResult[] {
  const titles: { href: string; title: string }[] = []
  for (const m of html.matchAll(TITLE_RE)) titles.push({ href: m[1], title: m[2] })
  const snippets: string[] = []
  for (const m of html.matchAll(SNIPPET_RE)) snippets.push(m[1])

  const out: SearchResult[] = []
  const n = Math.min(titles.length, snippets.length)
  for (let i = 0; i < n; i++) {
    const title = trimTo(cleanText(titles[i].title), TITLE_MAX)
    const url = resolveDdgUrl(titles[i].href)
    const snippet = trimTo(cleanText(snippets[i]), SNIPPET_MAX)
    if (!title || !url) continue
    out.push({ title, url, snippet })
  }
  return out
}

// ── Appeler un moteur ──────────────────────────────────────────────────────

/** Le moteur (ou l'une de ses redirections) est sur la liste bloquée. */
class EngineBlockedError extends Error {
  constructor(readonly host: string) {
    super(`search engine ${host} is blocked`)
    this.name = 'EngineBlockedError'
  }
}

const ENGINE_MAX_REDIRECTS = 5

type EngineFetch = (url: string, init: RequestInit) => Promise<Response>

/**
 * Un hôte de moteur passe-t-il la liste ? Par son nom, puis — si la liste contient
 * des adresses ou des plages — par les adresses que ce nom résout. (La connexion
 * refait sa propre résolution : un nom dont la réponse change entre les deux
 * pourrait passer ; les moteurs sont choisis par l'utilisateur, pas par le modèle.)
 */
async function assertEngineAllowed(url: URL): Promise<void> {
  const host = url.hostname
  if (isHostBlocked(host)) throw new EngineBlockedError(host)
  const list = currentBlocklist()
  if (list.addresses.size === 0 && list.ranges.length === 0) return
  const bare = host.replace(/^\[|\]$/g, '')
  if (net.isIP(bare) !== 0) return // une adresse écrite en chiffres : déjà jugée par isHostBlocked
  let addresses: dns.LookupAddress[]
  try {
    addresses = await dns.promises.lookup(bare, { all: true })
  } catch {
    return // nom introuvable : la requête échouera d'elle-même
  }
  if (addresses.some((a) => isAddressBlocked(a.address, list))) throw new EngineBlockedError(host)
}

/** fetch d'un moteur, redirections suivies À LA MAIN : chaque saut repasse par la liste, et s'ajoute à `hops`. */
async function engineFetch(url: string, init: RequestInit, hops: string[]): Promise<Response> {
  let current = new URL(url)
  let request = init
  for (let hop = 0; hop <= ENGINE_MAX_REDIRECTS; hop++) {
    await assertEngineAllowed(current)
    const res = await fetch(current, { ...request, redirect: 'manual' })
    const location = res.headers.get('location')
    if (![301, 302, 303, 307, 308].includes(res.status) || !location) return res
    await res.body?.cancel().catch(() => undefined)
    current = new URL(location, current)
    if (current.protocol !== 'http:' && current.protocol !== 'https:') throw new Error('invalid redirection')
    hops.push(current.href)
    // 303, et 301/302 après un POST (comme les navigateurs) : la suite se fait en GET, sans corps.
    const method = (request.method ?? 'GET').toUpperCase()
    if (res.status === 303 || ((res.status === 301 || res.status === 302) && method === 'POST')) {
      request = { ...request, method: 'GET', body: undefined }
    }
  }
  throw new Error('too many redirections')
}

async function fetchDdg(query: string, count: number, signal: AbortSignal, get: EngineFetch): Promise<SearchResult[]> {
  const url = `https://${DDG_HOST}/html/?q=${encodeURIComponent(query)}`
  const res = await get(url, {
    signal,
    headers: { 'User-Agent': USER_AGENT, 'Accept-Language': 'en-US,en;q=0.9,fr;q=0.8' },
  })
  if (!res.ok) throw new Error(`DuckDuckGo search failed: HTTP ${res.status}`)
  return parseDdgHtml(await res.text()).slice(0, count)
}

interface SearxngResult {
  title?: unknown
  url?: unknown
  content?: unknown
}

async function fetchSearxng(baseUrl: string, query: string, count: number, signal: AbortSignal, get: EngineFetch): Promise<SearchResult[]> {
  const url = `${baseUrl.replace(/\/+$/, '')}/search?q=${encodeURIComponent(query)}&format=json`
  const res = await get(url, { signal, headers: { Accept: 'application/json' } })
  if (!res.ok) throw new Error(`SearXNG search failed: HTTP ${res.status}`)
  const data = (await res.json()) as { results?: SearxngResult[] }
  const results = Array.isArray(data.results) ? data.results : []
  return results.slice(0, count).map((r) => ({
    title: trimTo(String(r.title ?? '').trim(), TITLE_MAX),
    url: String(r.url ?? '').trim(),
    snippet: trimTo(String(r.content ?? '').trim(), SNIPPET_MAX),
  }))
}

interface TavilyResult {
  title?: unknown
  url?: unknown
  content?: unknown
}

async function fetchTavily(apiKey: string, query: string, count: number, signal: AbortSignal, get: EngineFetch): Promise<SearchResult[]> {
  const res = await get(`https://${TAVILY_HOST}/search`, {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ api_key: apiKey, query, max_results: count }),
  })
  if (!res.ok) throw new Error(`Tavily search failed: HTTP ${res.status}`)
  const data = (await res.json()) as { results?: TavilyResult[] }
  const results = Array.isArray(data.results) ? data.results : []
  return results.slice(0, count).map((r) => ({
    title: trimTo(String(r.title ?? '').trim(), TITLE_MAX),
    url: String(r.url ?? '').trim(),
    snippet: trimTo(String(r.content ?? '').trim(), SNIPPET_MAX),
  }))
}

// Garde-fou : un échec ou une recherche vide reste un résultat d'outil NORMAL
// (jamais un throw) avec une consigne directive — sans ça, un modèle « thinking »
// (observé avec Qwen A3B) rumine la marche à suivre et peut cramer tout son
// maxTokens dessus au lieu de répondre.
const NO_RESULTS_GUARD = 'Answer from your own knowledge, or briefly tell the user the search failed. Do not retry.'

const DDG_HOST = 'html.duckduckgo.com'
const TAVILY_HOST = 'api.tavily.com'

function hostOfUrl(url: string): string {
  try {
    return new URL(url).hostname
  } catch {
    return ''
  }
}

function blockedEngineText(host: string): string {
  return `Web search is not available: the search engine (${host}) is blocked by the person who runs this app. ${NO_RESULTS_GUARD}`
}

/**
 * Exécute web_search ; renvoie toujours un texte pour le modèle (jamais de throw ni de crash sur un échec réseau).
 * `who` : l'identifiant du personnage qui cherche, pour le journal des accès.
 */
export async function executeWebSearchTool(settings: Settings, args: Record<string, unknown>, who?: string): Promise<string> {
  const query = typeof args.query === 'string' ? args.query.trim() : ''
  if (!query) throw new Error('query is required')
  const rawCount = Number(args.count)
  const count = Number.isFinite(rawCount) && rawCount > 0 ? Math.min(Math.floor(rawCount), MAX_COUNT) : DEFAULT_COUNT
  const started = Date.now()
  let engine = settings.webSearchEngine === 'tavily' ? 'tavily' : settings.webSearchEngine === 'searxng' ? 'searxng' : 'duckduckgo'
  // Les redirections suivies, pour le journal (adresses nettoyées puis raccourcies).
  const hops: string[] = []
  const get: EngineFetch = (url, init) => engineFetch(url, init, hops)
  const withHops = (detail?: string): string | undefined => {
    if (hops.length === 0) return detail
    const short = (u: string): string => {
      const s = loggedTarget(u)
      return s.length > 160 ? s.slice(0, 158) + ' …' : s
    }
    return `${detail ? detail + ' · ' : ''}redirected: ${hops.map(short).join(' → ')}`
  }
  const note = (outcome: WebAccessOutcome, detail?: string, n?: number): void =>
    logWebAccess({ who, kind: 'search', target: query, engine, outcome, detail: withHops(detail), count: n, ms: Date.now() - started })
  const blocked = (host: string): boolean => host !== '' && isHostBlocked(host)
  // Un message d'erreur peut citer l'adresse du moteur, identifiants compris : nettoyé avant d'être montré ou noté.
  const reasonOf = (e: unknown): string =>
    scrubText(e instanceof Error && e.name === 'TimeoutError' ? 'timed out' : e instanceof Error ? e.message : String(e))

  let results: SearchResult[]
  try {
    if (settings.webSearchEngine === 'tavily') {
      const apiKey = settings.tavilyApiKey.trim()
      if (!apiKey) {
        note('failed', 'Tavily API key is not configured')
        return `Tavily API key is not configured. ${NO_RESULTS_GUARD}`
      }
      if (blocked(TAVILY_HOST)) {
        note('blocked', `search engine ${TAVILY_HOST} is blocked`)
        return blockedEngineText(TAVILY_HOST)
      }
      results = await fetchTavily(apiKey, query, count, AbortSignal.timeout(TIMEOUT_MS), get)
    } else if (settings.webSearchEngine === 'searxng') {
      const searxngUrl = settings.webSearchUrl.trim()
      if (!searxngUrl) {
        note('failed', 'SearXNG URL is not configured')
        return `SearXNG URL is not configured. ${NO_RESULTS_GUARD}`
      }
      const searxngHost = hostOfUrl(searxngUrl)
      if (blocked(searxngHost)) {
        note('blocked', `search engine ${searxngHost} is blocked`)
        return blockedEngineText(searxngHost)
      }
      try {
        results = await fetchSearxng(searxngUrl, query, count, AbortSignal.timeout(TIMEOUT_MS), get)
      } catch (e) {
        // Bloqué par la liste (son adresse, une redirection) : c'est un refus, pas une panne — pas de secours.
        if (e instanceof EngineBlockedError) throw e
        // SearXNG injoignable (Docker arrêté, réseau, timeout, statut ou JSON invalide) :
        // on retombe sur DuckDuckGo pour cette requête plutôt que d'échouer — Tavily n'a
        // pas ce filet, c'est un choix explicite de l'utilisateur donc on le respecte tel quel.
        const reason = reasonOf(e)
        console.warn(`[web_search] SearXNG unreachable (${reason}), falling back to DuckDuckGo`)
        // Le secours aussi passe par la liste : DuckDuckGo bloqué, pas de secours.
        if (blocked(DDG_HOST)) {
          note('blocked', `SearXNG unreachable (${reason}); fallback ${DDG_HOST} is blocked`)
          return blockedEngineText(DDG_HOST)
        }
        engine = 'duckduckgo (fallback)'
        results = await fetchDdg(query, count, AbortSignal.timeout(TIMEOUT_MS), get)
      }
    } else {
      if (blocked(DDG_HOST)) {
        note('blocked', `search engine ${DDG_HOST} is blocked`)
        return blockedEngineText(DDG_HOST)
      }
      results = await fetchDdg(query, count, AbortSignal.timeout(TIMEOUT_MS), get)
    }
  } catch (e) {
    if (e instanceof EngineBlockedError) {
      note('blocked', `search engine ${e.host} is blocked`)
      return blockedEngineText(e.host)
    }
    const reason = reasonOf(e)
    note('failed', reason)
    return `Web search failed (${reason}). ${NO_RESULTS_GUARD}`
  }
  // Chaque résultat sous la forme même qui sera montrée : adresse complète, titre et
  // extrait sur une ligne. Ce qui n'est pas une page Web est écarté.
  const normalized = results
    .map((r) => ({ title: oneLine(r.title), url: normalizeResultUrl(r.url), snippet: oneLine(r.snippet) }))
    .filter((r) => r.url !== '')
  // Un résultat qui mène à un hôte bloqué n'est pas montré : le modèle ne saurait
  // qu'en faire (web_open le refuserait), et la liste dit « jamais ce site ».
  const shown = normalized.filter((r) => !isUrlBlocked(r.url))
  const hidden = normalized.length - shown.length
  const hiddenNote = hidden > 0 ? `${hidden} result${hidden > 1 ? 's' : ''} hidden: blocked by the person who runs this app` : ''
  if (shown.length === 0) {
    note('empty', hiddenNote || undefined, 0)
    return `No web results found for "${query}".${hidden > 0 ? ` (${hiddenNote}.)` : ''} ${NO_RESULTS_GUARD}`
  }
  note('ok', hiddenNote || undefined, shown.length)
  const text = shown.map((r, i) => `${i + 1}. ${r.title}\n${r.url}\n${r.snippet}`).join('\n\n')
  return hidden > 0 ? `${text}\n\n(${hiddenNote}.)` : text
}
