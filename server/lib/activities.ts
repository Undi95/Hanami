// Activités : ce qu'un personnage fait au-delà de la conversation.
//
//  - « solo » : le personnage la lance LUI-MÊME — le personnage du côté
//    autonome, avec l'outil activity_start — et seulement celles que
//    l'utilisateur autorise une à une (data/activities/solo-permissions.json).
//  - « duo » : l'utilisateur la lance depuis le menu, et ils la font ensemble.
//
// Une activité, c'est un TEXTE : son nom, ses modes, les outils des Réglages
// dont elle a besoin, et ses règles en mots simples, que le personnage lit tant
// qu'elle dure. Hanami en fournit quelques-unes ; chacun peut écrire les siennes
// (data/activities/<id>.md, ou le formulaire du menu). Hanami fournit seulement
// ce qu'un modèle ne sait pas faire honnêtement : tenir l'état d'un jeu, et y
// jouer selon les règles (le jeu Fusion, server/lib/fusion.ts).
//
// L'activité en cours d'un personnage vit dans son dossier (activity.json) :
// une à la fois, elle part avec lui (suppression, sauvegarde).
import fs from 'node:fs'
import path from 'node:path'
import { DATA_DIR, sanitizeFileName, slugify } from './storage'
import { DIRECTIONS, bestTile, boardText, legalMoves, move, newGame, normalizeGame, type Direction, type FusionGame, type Rng } from './fusion'
import { CodedError, ErrorCodes } from '../../shared/errorCodes'
import type { ActivityFull, ActivityInfo, ActivityMode, ActivityNeed, ActivityViewKind, CurrentActivity, FusionView, Settings } from '../../shared/types'

export const ACTIVITIES_DIR = path.join(DATA_DIR, 'activities')
const PERMISSIONS_FILE = path.join(ACTIVITIES_DIR, 'solo-permissions.json')
const DELETED_DIR = path.join(ACTIVITIES_DIR, 'deleted')
const CHARACTERS_DIR = path.join(DATA_DIR, 'characters')
export const NAME_MAX = 60
export const DESCRIPTION_MAX = 300
export const RULES_MAX = 8000
const NEEDS: readonly ActivityNeed[] = ['webSearch', 'webOpen', 'files', 'memory']
const MODES: readonly ActivityMode[] = ['solo', 'duo']

interface Definition {
  id: string
  name: string
  description: string
  modes: ActivityMode[]
  needs: ActivityNeed[]
  rules: string
  builtin: boolean
  view?: ActivityViewKind
}

// ── Les activités fournies ─────────────────────────────────────────────────
// Leurs noms et descriptions s'affichent traduits côté client (par leur id) ;
// ce qui est ici est ce que le MODÈLE lit — en anglais, comme ses autres consignes.

const FUSION_RULES =
  'Fusion is a tile game on a 4 x 4 board. Each move slides every tile in one direction (up, down, left or right); ' +
  'two equal tiles that meet merge into one, worth their sum, which is added to the score (a tile merges only once per move). ' +
  'After each move that changes the board, a new tile (a 2, sometimes a 4) appears on an empty square. ' +
  'The game ends when no move changes the board anymore. Play with fusion_move, one move per call, ' +
  'and try to build the biggest tile you can — keeping the biggest tile in a corner usually helps.'

const BUILTINS: readonly Definition[] = [
  {
    id: 'web-reading',
    name: 'Reading the web',
    description: 'Pick a subject you are curious about, read about it on the web, and keep what you learn.',
    modes: ['solo'],
    needs: ['webSearch'],
    builtin: true,
    rules:
      'Pick a subject you are curious about — something from your conversations, one of your interests, or something new. ' +
      'Search the web for it, open a page or two if you can, and read. Keep what you learn: if you have file tools, add a short dated ' +
      'entry to reading-notes.md in your folder (read it first to keep what is already there); otherwise save the essentials to memory. ' +
      'You may continue over several turns. When you are done with the subject, call activity_stop.',
  },
  {
    id: 'journal',
    name: 'Keeping a journal',
    description: 'Write a few lines in your own journal: your day, your thoughts, how you feel.',
    modes: ['solo'],
    needs: ['files'],
    builtin: true,
    rules:
      'Write a short entry in your journal: a few lines about your day — what you did, what you thought about, how you feel, ' +
      'what you would like to do next. Add it to journal.md in your folder under today\'s date (read the file first to keep what ' +
      'is already there). It is yours: write it for yourself. When the entry is written, call activity_stop.',
  },
  {
    id: 'fusion',
    name: 'Fusion',
    description: 'A tile game: slide the tiles, merge equal ones, build the biggest tile you can.',
    modes: ['solo', 'duo'],
    needs: [],
    builtin: true,
    view: 'fusion',
    rules: FUSION_RULES,
  },
]

const BUILTIN_IDS = new Set(BUILTINS.map((d) => d.id))

// ── Les activités de l'utilisateur : data/activities/<id>.md ───────────────
// Un en-tête simple entre deux lignes « --- » (name, description, modes,
// needs), puis les règles. Un fichier mal formé est écarté, jamais deviné.

const ID_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/
const BOM = String.fromCharCode(0xfeff)

function cleanList<T extends string>(raw: string, allowed: readonly T[]): T[] {
  const out: T[] = []
  for (const part of raw.split(',')) {
    const v = part.trim() as T
    if (allowed.includes(v) && !out.includes(v)) out.push(v)
  }
  return out
}

/** Le texte d'un fichier d'activité, compris : null s'il est mal formé. */
export function parseActivityFile(id: string, text: string): Definition | null {
  const lines = (text.startsWith(BOM) ? text.slice(1) : text).split(/\r\n|\r|\n/)
  if (lines[0]?.trim() !== '---') return null
  const end = lines.indexOf('---', 1)
  if (end < 0) return null
  const head: Record<string, string> = {}
  for (const line of lines.slice(1, end)) {
    const colon = line.indexOf(':')
    if (colon <= 0) continue
    head[line.slice(0, colon).trim().toLowerCase()] = line.slice(colon + 1).trim()
  }
  const name = (head.name ?? '').slice(0, NAME_MAX)
  const modes = cleanList(head.modes ?? '', MODES)
  const rules = lines.slice(end + 1).join('\n').trim().slice(0, RULES_MAX)
  if (!name || modes.length === 0 || !rules) return null
  return {
    id,
    name,
    description: (head.description ?? '').slice(0, DESCRIPTION_MAX),
    modes,
    needs: cleanList(head.needs ?? '', NEEDS),
    rules,
    builtin: false,
  }
}

/** Le fichier d'une activité : l'en-tête, puis les règles. */
export function activityFileText(d: { name: string; description: string; modes: ActivityMode[]; needs: ActivityNeed[]; rules: string }): string {
  const oneLine = (s: string): string => s.replace(/[\r\n]+/g, ' ').trim()
  return [
    '---',
    `name: ${oneLine(d.name)}`,
    `description: ${oneLine(d.description)}`,
    `modes: ${d.modes.join(', ')}`,
    `needs: ${d.needs.join(', ')}`,
    '---',
    d.rules.trim(),
    '',
  ].join('\n')
}

function userDefinitions(): Definition[] {
  let names: string[]
  try {
    names = fs.readdirSync(ACTIVITIES_DIR)
  } catch {
    return []
  }
  const out: Definition[] = []
  for (const f of names) {
    if (!f.endsWith('.md')) continue
    const id = f.slice(0, -3)
    if (!ID_RE.test(id) || BUILTIN_IDS.has(id)) continue
    try {
      const d = parseActivityFile(id, fs.readFileSync(path.join(ACTIVITIES_DIR, f), 'utf8'))
      if (d) out.push(d)
    } catch {
      // illisible : écarté
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name))
}

function definition(id: string): Definition | null {
  return BUILTINS.find((d) => d.id === id) ?? userDefinitions().find((d) => d.id === id) ?? null
}

// ── Les autorisations « seule » de l'utilisateur ───────────────────────────

function readPermissions(): Set<string> {
  try {
    const raw = JSON.parse(fs.readFileSync(PERMISSIONS_FILE, 'utf8')) as { allowed?: unknown }
    return new Set(Array.isArray(raw.allowed) ? raw.allowed.filter((x): x is string => typeof x === 'string') : [])
  } catch {
    return new Set() // absent ou illisible : rien n'est autorisé (opt-in)
  }
}

function writeAtomic(file: string, text: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = file + '.tmp'
  fs.writeFileSync(tmp, text)
  fs.renameSync(tmp, file)
}

export function setSoloAllowed(id: string, allowed: boolean): void {
  const d = definition(id)
  if (!d) throw new CodedError(ErrorCodes.activityNotFound, { id })
  if (!d.modes.includes('solo')) throw new CodedError(ErrorCodes.activityModeInvalid)
  const set = readPermissions()
  if (allowed) set.add(id)
  else set.delete(id)
  writeAtomic(PERMISSIONS_FILE, JSON.stringify({ allowed: [...set].sort() }, null, 2))
}

// ── La liste ────────────────────────────────────────────────────────────────

/** Ce qui manque dans les Réglages pour ces besoins. */
export function missingNeeds(needs: ActivityNeed[], settings: Settings): ActivityNeed[] {
  return needs.filter(
    (n) =>
      (n === 'webSearch' && !settings.webSearchEnabled) ||
      (n === 'webOpen' && !settings.webOpenEnabled) ||
      (n === 'files' && !settings.fileToolsEnabled) ||
      (n === 'memory' && !settings.memoryEnabled),
  )
}

function infoOf(d: Definition, settings: Settings, allowed: Set<string>): ActivityInfo {
  return {
    id: d.id,
    name: d.name,
    description: d.description,
    modes: d.modes,
    needs: d.needs,
    builtin: d.builtin,
    soloAllowed: d.modes.includes('solo') && allowed.has(d.id),
    missing: missingNeeds(d.needs, settings),
    ...(d.view ? { view: d.view } : {}),
  }
}

/** Toutes les activités : celles fournies d'abord, puis celles de l'utilisateur. */
export function listActivities(settings: Settings): ActivityInfo[] {
  const allowed = readPermissions()
  return [...BUILTINS, ...userDefinitions()].map((d) => infoOf(d, settings, allowed))
}

export function getActivity(id: string, settings: Settings): ActivityFull | null {
  const d = definition(id)
  return d ? { ...infoOf(d, settings, readPermissions()), rules: d.rules } : null
}

// ── Créer, modifier, retirer les siennes ───────────────────────────────────

export interface ActivityInput {
  name: string
  description: string
  modes: ActivityMode[]
  needs: ActivityNeed[]
  rules: string
}

/** Un formulaire reçu tel quel (corps JSON) : validé, ou null. */
export function normalizeActivityInput(raw: unknown): ActivityInput | null {
  if (raw === null || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const str = (v: unknown, max: number): string => (typeof v === 'string' ? v.replace(/[\r\n]+/g, ' ').trim().slice(0, max) : '')
  const name = str(r.name, NAME_MAX)
  const rules = typeof r.rules === 'string' ? r.rules.trim().slice(0, RULES_MAX) : ''
  const modes = Array.isArray(r.modes) ? cleanList(r.modes.filter((x) => typeof x === 'string').join(','), MODES) : []
  const needs = Array.isArray(r.needs) ? cleanList(r.needs.filter((x) => typeof x === 'string').join(','), NEEDS) : []
  if (!name || !rules || modes.length === 0) return null
  return { name, description: str(r.description, DESCRIPTION_MAX), modes, needs, rules }
}

export function createActivity(input: ActivityInput): string {
  const base = slugify(input.name)
  let id = BUILTIN_IDS.has(base) ? `${base}-2` : base
  for (let n = 2; fs.existsSync(path.join(ACTIVITIES_DIR, `${id}.md`)) || BUILTIN_IDS.has(id); n++) id = `${base}-${n}`
  writeAtomic(path.join(ACTIVITIES_DIR, `${id}.md`), activityFileText(input))
  return id
}

function ownFile(id: string): string {
  if (BUILTIN_IDS.has(id)) throw new CodedError(ErrorCodes.activityBuiltin)
  if (!ID_RE.test(id)) throw new CodedError(ErrorCodes.activityNotFound, { id })
  const file = path.join(ACTIVITIES_DIR, `${sanitizeFileName(id)}.md`)
  if (!fs.existsSync(file)) throw new CodedError(ErrorCodes.activityNotFound, { id })
  return file
}

export function updateActivity(id: string, input: ActivityInput): void {
  writeAtomic(ownFile(id), activityFileText(input))
}

/** Retirée de la liste, jamais effacée : le fichier est mis de côté (activities/deleted/). */
export function removeActivity(id: string): void {
  const file = ownFile(id)
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+$/, '').replace('T', '-')
  fs.mkdirSync(DELETED_DIR, { recursive: true })
  fs.renameSync(file, path.join(DELETED_DIR, `${id}-${stamp}.md`))
  const set = readPermissions()
  if (set.delete(id)) writeAtomic(PERMISSIONS_FILE, JSON.stringify({ allowed: [...set].sort() }, null, 2))
}

// ── L'activité en cours d'un personnage ────────────────────────────────────

interface Stored {
  id: string
  mode: ActivityMode
  by: 'user' | 'model'
  startedAt: string
  chatId?: string
  fusion?: { game: FusionGame; turn?: 'user' | 'model'; last?: FusionView['last'] }
}

function currentFile(characterId: string): string {
  return path.join(CHARACTERS_DIR, sanitizeFileName(characterId), 'activity.json')
}

function readStored(characterId: string): Stored | null {
  let raw: Partial<Stored>
  try {
    raw = JSON.parse(fs.readFileSync(currentFile(characterId), 'utf8')) as Partial<Stored>
  } catch {
    return null
  }
  if (typeof raw.id !== 'string' || !definition(raw.id)) return null
  const mode: ActivityMode = raw.mode === 'duo' ? 'duo' : 'solo'
  const out: Stored = {
    id: raw.id,
    mode,
    by: raw.by === 'user' ? 'user' : 'model',
    startedAt: typeof raw.startedAt === 'string' ? raw.startedAt : new Date(0).toISOString(),
    ...(typeof raw.chatId === 'string' && raw.chatId ? { chatId: raw.chatId } : {}),
  }
  if (raw.id === 'fusion') {
    const game = normalizeGame(raw.fusion?.game)
    if (!game) return null // partie abîmée : l'activité est comme finie
    const turn = mode === 'duo' ? (raw.fusion?.turn === 'model' ? 'model' : 'user') : undefined
    const last = raw.fusion?.last
    out.fusion = {
      game,
      ...(turn ? { turn } : {}),
      ...(last && (last.by === 'user' || last.by === 'model') && DIRECTIONS.includes(last.direction)
        ? { last: { by: last.by, direction: last.direction, ...(last.auto === true ? { auto: true as const } : {}) } }
        : {}),
    }
  }
  return out
}

function writeStored(characterId: string, s: Stored): void {
  writeAtomic(currentFile(characterId), JSON.stringify(s, null, 2))
}

function viewOf(s: Stored): CurrentActivity {
  const d = definition(s.id)!
  const cur: CurrentActivity = {
    id: s.id,
    name: d.name,
    mode: s.mode,
    by: s.by,
    startedAt: s.startedAt,
    ...(s.chatId ? { chatId: s.chatId } : {}),
    ...(d.view ? { view: d.view } : {}),
  }
  if (s.fusion) {
    const g = s.fusion.game
    cur.fusion = {
      cells: g.cells,
      score: g.score,
      moves: g.moves,
      over: g.over,
      best: bestTile(g),
      ...(s.fusion.turn ? { turn: s.fusion.turn } : {}),
      ...(s.fusion.last ? { last: s.fusion.last } : {}),
    }
  }
  return cur
}

export function currentActivity(characterId: string): CurrentActivity | null {
  const s = readStored(characterId)
  return s ? viewOf(s) : null
}

/**
 * Lance une activité. L'utilisateur lance une activité à deux (elle remplace
 * celle en cours, il a toujours le dernier mot) ; le personnage ne lance qu'une
 * activité seule, autorisée, dont les outils sont là, et s'il n'en fait aucune.
 */
export function startActivity(
  characterId: string,
  id: string,
  mode: ActivityMode,
  by: 'user' | 'model',
  settings: Settings,
  opts: { chatId?: string; rng?: Rng; now?: Date } = {},
): CurrentActivity {
  const d = definition(id)
  if (!d) throw new CodedError(ErrorCodes.activityNotFound, { id })
  if (!d.modes.includes(mode)) throw new CodedError(ErrorCodes.activityModeInvalid)
  if (by === 'model') {
    if (mode !== 'solo' || !readPermissions().has(id)) throw new CodedError(ErrorCodes.activityNotAllowed)
    if (readStored(characterId)) throw new CodedError(ErrorCodes.activityBusy)
  }
  if (missingNeeds(d.needs, settings).length > 0) throw new CodedError(ErrorCodes.activityMissingTools)
  const s: Stored = {
    id,
    mode,
    by,
    startedAt: (opts.now ?? new Date()).toISOString(),
    ...(opts.chatId ? { chatId: opts.chatId } : {}),
  }
  if (id === 'fusion') s.fusion = { game: newGame(opts.rng ?? Math.random), ...(mode === 'duo' ? { turn: 'user' as const } : {}) }
  writeStored(characterId, s)
  return viewOf(s)
}

/** Termine l'activité en cours (rien en cours : rien à faire). */
export function stopActivity(characterId: string): void {
  fs.rmSync(currentFile(characterId), { force: true })
}

// ── Fusion : un coup ────────────────────────────────────────────────────────

export type FusionMoveResult =
  | { kind: 'moved'; view: FusionView; ended: boolean }
  | { kind: 'blocked'; legal: Direction[] }

/**
 * Un coup de Fusion pour `by`. À deux, chacun son tour : un coup hors de son
 * tour est refusé. Un coup qui ne bouge rien ne compte pas. Seul, une partie
 * finie termine l'activité ; à deux, elle reste affichée jusqu'à ce qu'on la ferme.
 */
export function playFusion(characterId: string, by: 'user' | 'model', direction: Direction, rng: Rng = Math.random, auto = false): FusionMoveResult {
  const s = readStored(characterId)
  if (!s || !s.fusion) throw new CodedError(ErrorCodes.activityNone)
  if (s.mode === 'duo' && s.fusion.turn !== by) throw new CodedError(ErrorCodes.activityNotYourTurn)
  if (s.fusion.game.over) throw new CodedError(ErrorCodes.activityNone)
  const r = move(s.fusion.game, direction, rng)
  if (!r.moved) return { kind: 'blocked', legal: legalMoves(s.fusion.game) }
  s.fusion = {
    game: r.game,
    ...(s.mode === 'duo' ? { turn: by === 'user' ? ('model' as const) : ('user' as const) } : {}),
    last: { by, direction, ...(auto ? { auto: true as const } : {}) },
  }
  const ended = s.mode === 'solo' && r.game.over
  if (ended) stopActivity(characterId)
  else writeStored(characterId, s)
  return { kind: 'moved', view: viewOf(s).fusion!, ended }
}

// ── Ce que voit le modèle : le bloc, et les outils ─────────────────────────

const isAutonomous = (characterId: string, settings: Settings): boolean =>
  settings.autonomousCharacter !== '' && settings.autonomousCharacter === characterId

/** Les activités que le personnage autonome peut lancer lui-même maintenant. */
function startable(characterId: string, settings: Settings): Definition[] {
  if (!isAutonomous(characterId, settings) || settings.modelMode === 'simple') return []
  const allowed = readPermissions()
  return [...BUILTINS, ...userDefinitions()].filter(
    (d) => d.modes.includes('solo') && allowed.has(d.id) && missingNeeds(d.needs, settings).length === 0,
  )
}

function fusionStatus(f: NonNullable<Stored['fusion']>, mode: ActivityMode): string {
  const g = f.game
  const lines = [`Board (score ${g.score}, move ${g.moves}, biggest tile ${bestTile(g)}):`, boardText(g)]
  if (g.over) lines.push(`The game is over: no move changes the board anymore. Final score: ${g.score}.`)
  else {
    lines.push(`Moves that change the board: ${legalMoves(g).join(', ')}.`)
    if (mode === 'duo') {
      lines.push(f.turn === 'model' ? 'It is your move.' : 'It is the user\'s move: do not call fusion_move until they have played.')
    }
  }
  if (f.last) lines.push(`Last move: ${f.last.direction}, by ${f.last.by === 'model' ? 'you' : 'the user'}.`)
  return lines.join('\n')
}

/** Le bloc ajouté au prompt système : l'activité en cours, ou celles qu'il peut lancer. '' sinon. */
export function activityBlock(characterId: string, settings: Settings): string {
  const s = readStored(characterId)
  if (s) {
    const d = definition(s.id)!
    const how = s.mode === 'duo' ? 'with the user' : 'on your own'
    const parts = [`\n\n## Current activity: ${d.name} (${how})\n${d.rules}`]
    if (s.fusion) parts.push(fusionStatus(s.fusion, s.mode))
    if (s.by === 'model') parts.push('You may finish it at any time with activity_stop.')
    return parts.join('\n\n')
  }
  const list = startable(characterId, settings)
  if (list.length === 0) return ''
  return (
    '\n\n## Activities you may start on your own\n' +
    list.map((d) => `- ${d.id}: ${d.name} — ${d.description}`).join('\n') +
    '\nStart one with activity_start when you feel like it — one at a time.'
  )
}

export const ACTIVITY_TOOL_NAMES = ['activity_start', 'activity_stop', 'fusion_move'] as const

/** Les outils d'activité offerts pour CE personnage, maintenant. */
export function activityToolDefs(characterId: string, settings: Settings): unknown[] {
  if (settings.modelMode === 'simple') return []
  const s = readStored(characterId)
  const defs: unknown[] = []
  if (!s) {
    const list = startable(characterId, settings)
    if (list.length > 0) {
      defs.push({
        type: 'function',
        function: {
          name: 'activity_start',
          description: 'Start one of your own activities (one at a time). Only the activities listed in your instructions are allowed.',
          parameters: {
            type: 'object',
            properties: { id: { type: 'string', enum: list.map((d) => d.id), description: 'The activity to start' } },
            required: ['id'],
          },
        },
      })
    }
  }
  if (s && s.by === 'model') {
    defs.push({
      type: 'function',
      function: { name: 'activity_stop', description: 'Finish your current activity.', parameters: { type: 'object', properties: {} } },
    })
  }
  if (s && s.fusion && !s.fusion.game.over) {
    defs.push({
      type: 'function',
      function: {
        name: 'fusion_move',
        description:
          'Play one move in Fusion: slide every tile in this direction; equal tiles that meet merge. Returns the new board.' +
          (s.mode === 'duo' ? ' With the user you play one move each: call it only when it is your move.' : ''),
        parameters: {
          type: 'object',
          properties: { direction: { type: 'string', enum: [...DIRECTIONS], description: 'Where every tile slides' } },
          required: ['direction'],
        },
      },
    })
  }
  return defs
}

/** Exécute un outil d'activité ; rend toujours un texte pour le modèle. */
export function executeActivityTool(characterId: string, settings: Settings, name: string, args: Record<string, unknown>, rng: Rng = Math.random): string {
  if (name === 'activity_start') {
    const id = typeof args.id === 'string' ? args.id.trim() : ''
    if (!startable(characterId, settings).some((d) => d.id === id)) {
      throw new Error('this activity cannot be started now (not allowed, or another one is in progress)')
    }
    const cur = startActivity(characterId, id, 'solo', 'model', settings, { rng })
    const s = readStored(characterId)!
    return `Started: ${cur.name}.` + (s.fusion ? `\n${fusionStatus(s.fusion, 'solo')}` : '')
  }
  if (name === 'activity_stop') {
    const s = readStored(characterId)
    if (!s || s.by !== 'model') throw new Error('you have no activity of your own in progress')
    stopActivity(characterId)
    return 'Activity finished.'
  }
  if (name === 'fusion_move') {
    const direction = args.direction
    if (typeof direction !== 'string' || !(DIRECTIONS as readonly string[]).includes(direction)) {
      throw new Error('direction must be one of: up, down, left, right')
    }
    let r: FusionMoveResult
    try {
      r = playFusion(characterId, 'model', direction as Direction, rng)
    } catch (e) {
      if (e instanceof CodedError && e.code === ErrorCodes.activityNotYourTurn) throw new Error('it is the user\'s move: wait for them to play')
      if (e instanceof CodedError) throw new Error('there is no game of Fusion in progress')
      throw e
    }
    if (r.kind === 'blocked') return `That move changes nothing, it does not count. Moves that change the board: ${r.legal.join(', ')}.`
    const s = readStored(characterId)
    if (r.ended || !s?.fusion) {
      return `Moved ${direction}. The game is over: no move changes the board anymore. Final score: ${r.view.score}, biggest tile ${r.view.best}. The activity is finished.`
    }
    return `Moved ${direction}.\n${fusionStatus(s.fusion, s.mode)}`
  }
  throw new Error(`unknown tool: ${name}`)
}
