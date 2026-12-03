// La porte vers Internet : ce que les outils web (web_search, web_open) laissent
// sortir et entrer, sous le contrôle de l'utilisateur. Un modèle qui tourne seul,
// des heures durant, peut chercher et ouvrir des pages sans personne devant
// l'écran : l'utilisateur doit pouvoir lui interdire des sites, et voir après coup
// tout ce qui a été demandé. Deux fichiers dans <données>/web/ :
//
//   - blocked-hosts.txt — les hôtes que le modèle ne doit jamais atteindre. Une
//     entrée par ligne, « # » pour un commentaire. Un nom bloque aussi TOUS ses
//     sous-domaines ; une adresse IP bloque cette adresse, et une plage
//     (203.0.113.0/24, 2001:db8::/32) toutes les siennes — écrites en chiffres
//     dans l'adresse demandée ou obtenues en résolvant un nom, sous toutes leurs
//     écritures (::ffff:…, 64:ff9b::…). Une adresse collée en entier (https://…)
//     ne garde que son hôte. Le fichier se modifie à la main (UTF-8, ou UTF-16
//     avec sa marque) ou depuis les Réglages ; il est relu dès qu'il change.
//     Illisible ou trop gros : TOUT est bloqué (la liste ne s'ignore jamais en
//     silence). Une ligne non comprise est signalée, jamais devinée : une adresse
//     incomplète comme « 198.51.100 » n'est pas lue comme une autre adresse.
//
//   - access-log.jsonl — une ligne par accès demandé (recherche ou page), servi ou
//     refusé, redirections comprises. Jamais d'identifiants, de fragment ni de
//     valeur de paramètre secret (key, token…) : une adresse les perd avant d'être
//     notée. Plafonné : au-delà de LOG_MAX lignes restent les LOG_KEEP dernières,
//     plus les NET_KEEP derniers accès plus anciens qui ont touché le réseau (une
//     avalanche de refus n'efface pas ce qui est vraiment sorti). Noter ne fait
//     jamais échouer l'outil.
//
// Un nom d'hôte que ce module ne sait pas valider (étiquette qui commence par un
// tiret, caractère inattendu…) est quand même comparé à la liste par ses
// suffixes : un nom mal formé ne passe jamais faute d'être compris.
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { domainToASCII } from 'node:url'
import { DATA_DIR } from './storage'
import type { WebAccessEntry, WebBlocklistView } from '../../shared/types'

export const WEB_DIR = path.join(DATA_DIR, 'web')
export const BLOCKLIST_FILE = path.join(WEB_DIR, 'blocked-hosts.txt')
export const ACCESS_LOG_FILE = path.join(WEB_DIR, 'access-log.jsonl')
/** Ce que montrent les Réglages : le chemin DANS le dossier de données, jamais un chemin absolu. */
export const BLOCKLIST_SHOWN_PATH = 'web/blocked-hosts.txt'
export const BLOCKLIST_MAX_BYTES = 256 * 1024
const INVALID_SHOWN = 50
export const LOG_KEEP = 5000
export const LOG_MAX = 2 * LOG_KEEP
/** Accès plus anciens qui ont touché le réseau (servis, vides, échoués), gardés en plus lors d'un plafonnement. */
export const NET_KEEP = 2000
const TRIM_BACKOFF = 1000
const TARGET_MAX = 500
const DETAIL_MAX = 600
const WHO_MAX = 100
const LOG_READ_MAX = 1000

// ── Lignes ─────────────────────────────────────────────────────────────────

const LINE_SEP = String.fromCharCode(0x2028)
const PARA_SEP = String.fromCharCode(0x2029)
const NUL = String.fromCharCode(0)

/** Les lignes d'un texte, quelle que soit la fin de ligne (CRLF, CR, LF, séparateurs Unicode). */
function splitLines(text: string): string[] {
  const out: string[] = []
  let start = 0
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c === '\r' || c === '\n' || c === LINE_SEP || c === PARA_SEP) {
      out.push(text.slice(start, i))
      if (c === '\r' && text[i + 1] === '\n') i++
      start = i + 1
    }
  }
  out.push(text.slice(start))
  return out
}

// ── Adresses IP ────────────────────────────────────────────────────────────

/** Une adresse IP sous sa forme unique (IPv6 abrégée, en minuscules), ou null. */
export function canonicalAddress(address: string): string | null {
  const a = address.trim().replace(/^\[|\]$/g, '')
  const kind = net.isIP(a)
  if (kind === 4) return a
  if (kind !== 6) return null
  try {
    return new URL(`http://[${a}]/`).hostname.replace(/^\[|\]$/g, '')
  } catch {
    return null
  }
}

/** Les seize octets d'une IPv6 sous sa forme canonique (abrégée, sans queue en IPv4 pointée). */
function v6Bytes(v6: string): number[] | null {
  const halves = v6.split('::')
  if (halves.length > 2) return null
  const groups = (s: string): string[] => (s === '' ? [] : s.split(':'))
  const left = groups(halves[0])
  const right = halves.length === 2 ? groups(halves[1]) : []
  const fill = 8 - left.length - right.length
  if (fill < 0 || (halves.length === 1 && fill !== 0)) return null
  const bytes: number[] = []
  for (const g of [...left, ...Array<string>(fill).fill('0'), ...right]) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null
    const n = parseInt(g, 16)
    bytes.push(n >> 8, n & 255)
  }
  return bytes
}

function v4Bytes(v4: string): number[] {
  return v4.split('.').map((x) => Number(x))
}

const MAPPED_PREFIX = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 255, 255]
const NAT64_PREFIX = [0x00, 0x64, 0xff, 0x9b, 0, 0, 0, 0, 0, 0, 0, 0]

/** L'IPv4 portée par une IPv6 « ::ffff:a.b.c.d » ou NAT64 « 64:ff9b::a.b.c.d », sinon null. */
function embeddedV4(bytes: number[]): string | null {
  const starts = (p: number[]): boolean => p.every((b, i) => bytes[i] === b)
  return starts(MAPPED_PREFIX) || starts(NAT64_PREFIX) ? bytes.slice(12).join('.') : null
}

interface Range {
  v: 4 | 6
  bytes: number[]
  prefix: number
}

function inRange(bytes: number[], r: Range): boolean {
  let bits = r.prefix
  for (let i = 0; bits > 0; i++, bits -= 8) {
    const mask = bits >= 8 ? 255 : (0xff << (8 - bits)) & 0xff
    if ((bytes[i] & mask) !== (r.bytes[i] & mask)) return false
  }
  return true
}

// ── Noms d'hôtes ───────────────────────────────────────────────────────────

const LABEL = /^[a-z0-9_]([a-z0-9_-]*[a-z0-9_])?$/

/**
 * Un nom d'hôte ou une adresse sous sa forme comparable et VALIDE : minuscules,
 * sans crochets ni points finaux, nom international en ASCII (punycode). null si ce
 * n'est ni un nom de domaine bien formé ni une adresse.
 */
export function hostKey(raw: string): string | null {
  let h = raw.trim().toLowerCase()
  if (h.startsWith('[') && h.endsWith(']')) h = h.slice(1, -1)
  if (net.isIP(h) !== 0) return canonicalAddress(h)
  h = h.replace(/\.+$/, '')
  if (h === '' || h.length > 253) return null
  const ascii = domainToASCII(h)
  if (ascii === '' || ascii.length > 253) return null
  // L'analyseur d'adresses ramène aussi des chiffres (« 0x7f.1 ») à une IPv4.
  if (net.isIP(ascii) !== 0) return canonicalAddress(ascii)
  const labels = ascii.split('.')
  if (labels.some((l) => l.length === 0 || l.length > 63 || !LABEL.test(l))) return null
  return ascii
}

/** La forme de comparaison d'un nom que hostKey refuse : minuscules, sans crochets ni points finaux, punycode étiquette par étiquette. */
function looseHostKey(raw: string): string {
  let h = raw.trim().toLowerCase()
  if (h.startsWith('[') && h.endsWith(']')) h = h.slice(1, -1)
  h = h.replace(/\.+$/, '')
  if (h === '') return ''
  const whole = domainToASCII(h)
  if (whole !== '') return whole
  return h
    .split('.')
    .map((l) => (l === '' ? l : domainToASCII(l) || l))
    .join('.')
}

// ── La liste bloquée ───────────────────────────────────────────────────────

export interface Blocklist {
  domains: Set<string>
  addresses: Set<string>
  ranges: Range[]
  invalid: { line: number; text: string }[]
  /** Fichier présent mais illisible ou trop gros : tout est bloqué. */
  unreadable: boolean
}

const EMPTY: Blocklist = { domains: new Set(), addresses: new Set(), ranges: [], invalid: [], unreadable: false }

// Écritures numériques que l'analyseur d'adresses relirait comme une AUTRE adresse
// (« 198.51.100 » → 198.51.0.100, « 0x7f.1 » → 127.0.0.1, zéros en tête lus en octal).
const NUMERIC_LIKE = /^(0x[0-9a-f]*|[0-9]+)(\.(0x[0-9a-f]*|[0-9]*))*$/i
const SCHEME = /^[a-z][a-z0-9+.-]*:\/\//i

/** L'hôte d'une ligne de la liste : une adresse collée en entier, « *.nom », « .nom », « nom:port », « nom/chemin ». */
function entryHost(s: string): string | null {
  if (SCHEME.test(s)) {
    try {
      return new URL(s).hostname
    } catch {
      return null
    }
  }
  let h = s.replace(/^\*\./, '').replace(/^\./, '')
  const slash = h.indexOf('/')
  if (slash >= 0) h = h.slice(0, slash)
  if (h.startsWith('[')) {
    const end = h.indexOf(']')
    return end > 0 ? h.slice(1, end) : null
  }
  if (net.isIPv6(h)) return h
  const colon = h.lastIndexOf(':')
  if (colon >= 0) h = h.slice(0, colon)
  if (h === '' || /\s/.test(h)) return null
  return h
}

/** Une plage « adresse/longueur » (IPv4 ou IPv6), ou null. */
function parseRange(s: string): Range | null {
  const m = /^\[?([0-9a-f:.]+)\]?\/(\d{1,3})$/i.exec(s)
  if (!m) return null
  const prefix = Number(m[2])
  if (net.isIPv4(m[1])) return prefix <= 32 ? { v: 4, bytes: v4Bytes(m[1]), prefix } : null
  if (!net.isIPv6(m[1]) || prefix > 128) return null
  const c = canonicalAddress(m[1])
  const bytes = c === null ? null : v6Bytes(c)
  return bytes === null ? null : { v: 6, bytes, prefix }
}

/** Le texte de la liste, compris ligne par ligne. Une ligne non comprise est notée (les 50 premières), jamais devinée. */
export function parseBlocklist(text: string): Blocklist {
  const domains = new Set<string>()
  const addresses = new Set<string>()
  const ranges: Range[] = []
  const invalid: { line: number; text: string }[] = []
  const bad = (i: number, s: string): void => {
    if (invalid.length < INVALID_SHOWN) invalid.push({ line: i + 1, text: s.slice(0, 80) })
  }
  splitLines(text).forEach((line, i) => {
    const hash = line.indexOf('#')
    const s = (hash >= 0 ? line.slice(0, hash) : line).trim()
    if (s === '') return
    // « quelque-chose/chiffres » : une plage, ou une erreur — jamais l'adresse seule.
    if (!SCHEME.test(s) && /^[^/]+\/\d+$/.test(s)) {
      const r = parseRange(s)
      if (r) ranges.push(r)
      else bad(i, s)
      return
    }
    const host = entryHost(s)
    if (host === null) {
      bad(i, s)
      return
    }
    const bare = host.replace(/\.+$/, '')
    if (NUMERIC_LIKE.test(bare) && !net.isIPv4(bare)) {
      bad(i, s)
      return
    }
    const key = hostKey(host)
    if (key === null) {
      bad(i, s)
      return
    }
    if (net.isIP(key) !== 0) addresses.add(key)
    else domains.add(key)
  })
  return { domains, addresses, ranges, invalid, unreadable: false }
}

/** Le texte du fichier : UTF-8 (marque retirée) ou UTF-16 avec sa marque. null si ce n'est pas du texte (octet nul). */
export function decodeListFile(buf: Buffer): string | null {
  let text: string
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) text = buf.subarray(2).toString('utf16le')
  else if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    const body = Buffer.from(buf.subarray(2, 2 + ((buf.length - 2) & ~1)))
    body.swap16()
    text = body.toString('utf16le')
  } else if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) text = buf.subarray(3).toString('utf8')
  else text = buf.toString('utf8')
  return text.includes(NUL) ? null : text
}

let cached: { stamp: string; list: Blocklist } | null = null
let generation = 0

function loadBlocklist(): { stamp: string; list: Blocklist } {
  let st: fs.Stats
  try {
    st = fs.statSync(BLOCKLIST_FILE)
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') {
      cached = null
      return { stamp: `${generation}:none`, list: EMPTY }
    }
    return { stamp: `${generation}:unreadable`, list: { ...EMPTY, unreadable: true } }
  }
  const stamp = `${generation}:${st.mtimeMs}:${st.size}:${st.ino}`
  if (cached && cached.stamp === stamp) return cached
  let list: Blocklist
  if (!st.isFile() || st.size > BLOCKLIST_MAX_BYTES) list = { ...EMPTY, unreadable: true }
  else {
    try {
      const text = decodeListFile(fs.readFileSync(BLOCKLIST_FILE))
      list = text === null ? { ...EMPTY, unreadable: true } : parseBlocklist(text)
    } catch {
      list = { ...EMPTY, unreadable: true }
    }
  }
  cached = { stamp, list }
  return cached
}

/** La liste en vigueur : relue dès que le fichier change (date, taille), vide s'il n'existe pas. */
export function currentBlocklist(): Blocklist {
  return loadBlocklist().list
}

/** Change dès que la liste change : ce qui a été gardé sous une autre liste doit repasser par les gardes. */
export function blocklistStamp(): string {
  return loadBlocklist().stamp
}

/** L'adresse (déjà résolue, ou écrite en chiffres) est-elle bloquée ? Toutes ses écritures sont comparées. */
export function isAddressBlocked(address: string, list: Blocklist = currentBlocklist()): boolean {
  if (list.unreadable) return true
  if (list.addresses.size === 0 && list.ranges.length === 0) return false
  const c = canonicalAddress(address)
  if (c === null) return false
  const spellings = [c]
  const forms: { v: 4 | 6; bytes: number[] }[] = []
  let v4: string | null = null
  if (net.isIPv4(c)) v4 = c
  else {
    const b = v6Bytes(c)
    if (b !== null) {
      forms.push({ v: 6, bytes: b })
      v4 = embeddedV4(b)
    }
  }
  if (v4 !== null) {
    const b = v4Bytes(v4)
    forms.push({ v: 4, bytes: b }, { v: 6, bytes: [...MAPPED_PREFIX, ...b] }, { v: 6, bytes: [...NAT64_PREFIX, ...b] })
    spellings.push(v4)
    for (const prefix of ['::ffff:', '64:ff9b::']) {
      const s = canonicalAddress(prefix + v4)
      if (s !== null) spellings.push(s)
    }
  }
  if (spellings.some((s) => list.addresses.has(s))) return true
  return list.ranges.some((r) => forms.some((f) => f.v === r.v && inRange(f.bytes, r)))
}

/**
 * L'hôte est-il bloqué ? Un nom l'est s'il figure dans la liste, lui ou l'un de ses
 * domaines parents. Un nom que hostKey refuse est comparé quand même, par ses
 * suffixes : jamais d'issue par un nom mal formé.
 */
export function isHostBlocked(host: string, list: Blocklist = currentBlocklist()): boolean {
  if (list.unreadable) return true
  if (list.domains.size === 0 && list.addresses.size === 0 && list.ranges.length === 0) return false
  const key = hostKey(host) ?? looseHostKey(host)
  if (key === '') return false
  if (net.isIP(key) !== 0) return isAddressBlocked(key, list)
  let d = key
  for (;;) {
    if (list.domains.has(d)) return true
    const dot = d.indexOf('.')
    if (dot < 0) return false
    d = d.slice(dot + 1)
  }
}

/** L'hôte d'une adresse complète est-il bloqué ? Une adresse illisible ne l'est pas (les autres gardes la jugent). */
export function isUrlBlocked(url: string, list: Blocklist = currentBlocklist()): boolean {
  if (list.unreadable) return true
  try {
    return isHostBlocked(new URL(url).hostname, list)
  } catch {
    return false
  }
}

export function readBlocklistText(): string {
  try {
    return decodeListFile(fs.readFileSync(BLOCKLIST_FILE)) ?? ''
  } catch {
    return ''
  }
}

export function blocklistView(): WebBlocklistView {
  const list = currentBlocklist()
  return {
    text: list.unreadable ? '' : readBlocklistText(),
    file: BLOCKLIST_SHOWN_PATH,
    entries: list.domains.size + list.addresses.size + list.ranges.length,
    invalid: list.invalid,
    unreadable: list.unreadable,
  }
}

/** Écrit la liste en UTF-8 (écriture atomique : tmp + fsync + rename). Le texte est gardé tel quel, commentaires compris. */
export function writeBlocklistText(text: string): void {
  fs.mkdirSync(WEB_DIR, { recursive: true })
  const tmp = BLOCKLIST_FILE + '.tmp'
  const fd = fs.openSync(tmp, 'w')
  try {
    fs.writeSync(fd, text)
    fs.fsyncSync(fd)
  } finally {
    fs.closeSync(fd)
  }
  fs.renameSync(tmp, BLOCKLIST_FILE)
  generation++
  cached = null
}

// ── Ce qui est noté ────────────────────────────────────────────────────────

// Caractères de contrôle et de format (marques de direction, largeur nulle…),
// séparateurs de ligne et de paragraphe : une adresse ou une recherche choisie par
// le modèle (ou soufflée par une page) ne doit pas pouvoir maquiller le journal.
const INVISIBLE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu

function capped(s: string, max: number): string {
  const one = s.replace(INVISIBLE, ' ')
  if (one.length <= max) return one
  let cut = max - 1
  const last = one.charCodeAt(cut - 1)
  if (last >= 0xd800 && last <= 0xdbff) cut-- // jamais une moitié de caractère
  return one.slice(0, cut) + '…'
}

// Paramètres qui portent souvent un secret : leur valeur n'est jamais notée.
const SECRET_PARAM =
  /^(key|api[-_]?key|access[-_]?key|secret[-_]?key|private[-_]?key|token|access[-_]?token|refresh[-_]?token|id[-_]?token|auth|authorization|password|passwd|pwd|pass|secret|client[-_]?secret|sig|signature|session|session[-_]?id|sid|code|otp|jwt|bearer|credential|credentials)$/i

function redactQuery(search: string): string {
  if (search.length <= 1) return search
  const parts = search
    .slice(1)
    .split('&')
    .map((part) => {
      const eq = part.indexOf('=')
      if (eq < 0) return part
      let name = part.slice(0, eq)
      try {
        name = decodeURIComponent(name.replace(/\+/g, ' '))
      } catch {
        // nom mal encodé : comparé tel quel
      }
      return SECRET_PARAM.test(name.trim()) ? `${part.slice(0, eq)}=***` : part
    })
  return '?' + parts.join('&')
}

/**
 * Une adresse telle qu'elle est notée : sans identifiants ni fragment, valeurs des
 * paramètres secrets masquées, plafonnée. Ce qui n'est pas une adresse lisible
 * perd quand même tout « //…@ » (jusqu'au dernier « @ »).
 */
export function loggedTarget(target: string): string {
  try {
    const u = new URL(target)
    u.username = ''
    u.password = ''
    u.hash = ''
    u.search = redactQuery(u.search)
    return capped(u.href, TARGET_MAX)
  } catch {
    return capped(target.replace(/(\/\/)[^\s]*@/g, '$1'), TARGET_MAX)
  }
}

const URLISH = /(?:\b[a-z][a-z0-9+.-]*:)?\/\/[^\s'"<>]+/gi

/** Un texte libre (recherche, raison d'un échec, redirections…) : chaque adresse y est notée comme une cible. */
export function scrubText(text: string): string {
  return text.replace(URLISH, (u) => loggedTarget(u))
}

// ── Le journal ─────────────────────────────────────────────────────────────

let logLines: number | null = null
let nextTrimAt = LOG_MAX
let warned = false

function countLines(): number {
  try {
    const text = fs.readFileSync(ACCESS_LOG_FILE, 'utf8')
    let n = 0
    for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) n++
    return n
  } catch {
    return 0
  }
}

/** Une ligne d'un accès qui a touché le réseau : servi, sans résultat, ou échoué après une tentative. */
function touchedNetwork(line: string): boolean {
  return /"outcome":"(ok|empty|failed)"/.test(line)
}

/**
 * Plafonne le journal : les LOG_KEEP dernières lignes, précédées des NET_KEEP
 * derniers accès plus anciens qui ont touché le réseau. Écriture atomique ; si le
 * renommage est refusé (fichier tenu ouvert par un autre programme), réécriture
 * sur place.
 */
function trimLog(): void {
  const lines = fs.readFileSync(ACCESS_LOG_FILE, 'utf8').split('\n').filter((l) => l !== '')
  const cut = Math.max(0, lines.length - LOG_KEEP)
  const kept = [...lines.slice(0, cut).filter(touchedNetwork).slice(-NET_KEEP), ...lines.slice(cut)]
  const text = kept.length ? kept.join('\n') + '\n' : ''
  const tmp = ACCESS_LOG_FILE + '.tmp'
  try {
    fs.writeFileSync(tmp, text)
    fs.renameSync(tmp, ACCESS_LOG_FILE)
  } catch {
    try {
      fs.rmSync(tmp, { force: true })
    } catch {
      // rien à nettoyer
    }
    fs.writeFileSync(ACCESS_LOG_FILE, text)
  }
  logLines = kept.length
  nextTrimAt = LOG_MAX
}

/** Note un accès. Ne lève jamais : un journal en panne ne doit pas casser l'outil (un avertissement en console, une fois). */
export function logWebAccess(entry: Omit<WebAccessEntry, 'ts'>, now: Date = new Date()): void {
  try {
    const line: WebAccessEntry = {
      ts: now.toISOString(),
      ...(entry.who ? { who: capped(entry.who, WHO_MAX) } : {}),
      kind: entry.kind,
      target: entry.kind === 'open' ? loggedTarget(entry.target) : capped(scrubText(entry.target), TARGET_MAX),
      ...(entry.engine ? { engine: capped(entry.engine, 40) } : {}),
      outcome: entry.outcome,
      ...(entry.detail ? { detail: capped(scrubText(entry.detail), DETAIL_MAX) } : {}),
      ...(typeof entry.count === 'number' && Number.isFinite(entry.count) ? { count: Math.round(entry.count) } : {}),
      ...(typeof entry.ms === 'number' && Number.isFinite(entry.ms) ? { ms: Math.max(0, Math.round(entry.ms)) } : {}),
    }
    fs.mkdirSync(WEB_DIR, { recursive: true })
    if (logLines === null) logLines = countLines()
    fs.appendFileSync(ACCESS_LOG_FILE, JSON.stringify(line) + '\n')
    logLines++
    if (logLines > nextTrimAt) {
      try {
        trimLog()
      } catch (e) {
        nextTrimAt = logLines + TRIM_BACKOFF // on réessaiera plus tard, pas à chaque ligne
        throw e
      }
    }
  } catch (e) {
    if (!warned) {
      warned = true
      console.warn(`[web] access log unavailable: ${scrubText(e instanceof Error ? e.message : String(e))}`)
    }
  }
}

/** Les dernières lignes du journal, la plus récente d'abord. `problems` : seulement les refus et les échecs. */
export function readWebLog(limit = 200, problems = false): { entries: WebAccessEntry[]; total: number } {
  let text = ''
  try {
    text = fs.readFileSync(ACCESS_LOG_FILE, 'utf8')
  } catch {
    return { entries: [], total: 0 }
  }
  const all: WebAccessEntry[] = []
  for (const l of text.split('\n')) {
    if (l === '') continue
    try {
      const e = JSON.parse(l) as WebAccessEntry
      if (e && typeof e === 'object' && typeof e.ts === 'string' && typeof e.target === 'string') all.push(e)
    } catch {
      // ligne abîmée (coupure au milieu d'une écriture) : ignorée
    }
  }
  const wanted = problems ? all.filter((e) => e.outcome === 'blocked' || e.outcome === 'refused' || e.outcome === 'failed') : all
  const n = Math.max(1, Math.min(LOG_READ_MAX, Math.floor(limit) || 200))
  return { entries: wanted.slice(-n).reverse(), total: wanted.length }
}

export function clearWebLog(): void {
  try {
    fs.mkdirSync(WEB_DIR, { recursive: true })
    fs.writeFileSync(ACCESS_LOG_FILE, '')
  } finally {
    logLines = 0
    nextTrimAt = LOG_MAX
  }
}
