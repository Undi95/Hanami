// Couche API — tous les appels HTTP du client passent par ici.
// Le token de session (opaque, émis par /api/login) est envoyé en Authorization
// sur toutes les requêtes.
import type {
  ActivityFull,
  ActivityInfo,
  ActivityMode,
  ActivityNeed,
  AnimationFamily,
  AutonomyState,
  CurrentActivity,
  CharacterFull,
  CharacterLlm,
  CharacterMeta,
  ChatEvent,
  ChatMessage,
  ChatMeta,
  GreetingMode,
  MemoryFile,
  RestorePreview,
  RestoreResult,
  Settings,
  TurnLogEntry,
  UiPrefs,
  UiPrefsPatch,
  WebAccessEntry,
  WebBlocklistView,
} from '../../shared/types'
import type { EnvironmentCredit } from '../../shared/credits'
import { serverErrorText, translate as t } from './i18n'
import type { ErrorParams } from '../../shared/errorCodes'

const TOKEN_KEY = 'hanami_token'

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY)
}

export function setToken(token: string | null): void {
  if (token) localStorage.setItem(TOKEN_KEY, token)
  else localStorage.removeItem(TOKEN_KEY)
}

/** 401 du serveur → l'App affiche l'écran de connexion. */
export class AuthRequiredError extends Error {
  constructor() {
    super(t('authRequired'))
    this.name = 'AuthRequiredError'
  }
}

export class ApiError extends Error {
  status: number
  /** Code serveur (ErrorCodes) quand la réponse est codée — ex. `nothingToCompact`. */
  code?: string
  constructor(message: string, status: number, code?: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
  }
}

export function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

function authHeaders(): Record<string, string> {
  const token = getToken()
  return token ? { Authorization: `Bearer ${token}` } : {}
}

async function throwFromResponse(res: Response): Promise<never> {
  if (res.status === 401) throw new AuthRequiredError()
  let message = t('serverError', { status: res.status })
  let code: string | undefined
  try {
    const data = (await res.json()) as { error?: string; params?: ErrorParams }
    if (data.error) {
      // Contrat codes/phrases : data.error est un CODE — traduit ici, dans la
      // langue de l'UI. Code inconnu (serveur plus récent) : affiché tel quel ;
      // erreur non codée (message brut) : affichée telle quelle, comme avant.
      // Le code est aussi porté par l'ApiError (code) pour les rares logiques
      // qui doivent réagir à un cas précis — ex. « rien à compacter encore ».
      code = data.error
      message = serverErrorText(data.error, data.params) || message
    }
  } catch {
    /* corps non JSON */
  }
  throw new ApiError(message, res.status, code)
}

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch(url, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...authHeaders(),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
  } catch {
    throw new ApiError(t('serverUnreachable'), 0)
  }
  if (!res.ok) return throwFromResponse(res)
  return (await res.json()) as T
}

/** POST d'un fichier brut (imports PNG / JSONL). */
async function reqRaw<T>(url: string, file: Blob): Promise<T> {
  let res: Response
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream', ...authHeaders() },
      body: file,
    })
  } catch {
    throw new ApiError(t('serverUnreachable'), 0)
  }
  if (!res.ok) return throwFromResponse(res)
  return (await res.json()) as T
}

// ── Auth ───────────────────────────────────────────────────────────────────

export async function login(password: string): Promise<string> {
  let res: Response
  try {
    res = await fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    })
  } catch {
    throw new ApiError(t('serverUnreachable'), 0)
  }
  if (res.status === 401) throw new ApiError(t('wrongPassword'), 401)
  if (!res.ok) return throwFromResponse(res)
  const { token } = (await res.json()) as { token: string }
  setToken(token)
  return token
}

// ── Réglages ───────────────────────────────────────────────────────────────

// Le serveur ne renvoie JAMAIS les secrets en clair : password/apiKey arrivent
// vides, accompagnés d'indicateurs de présence. Type local (shared/types.ts intact).
export type SettingsView = Settings & { passwordSet: boolean; apiKeySet: boolean; tavilyApiKeySet: boolean }

// Sentinelle du PUT : '' = secret inchangé, CLEAR_SECRET = secret effacé (contrat serveur).
export const CLEAR_SECRET = '__clear__'

export function getSettings(): Promise<SettingsView> {
  return req('GET', '/api/settings')
}

export function putSettings(patch: Partial<Settings>): Promise<SettingsView> {
  return req('PUT', '/api/settings', patch)
}

export async function getModels(): Promise<string[]> {
  const r = await req<{ models: string[] }>('GET', '/api/settings/models')
  return r.models
}

/** Teste un backend avec des valeurs de formulaire SANS les persister (champs absents = réglages enregistrés). */
export async function testModels(input: { backendUrl?: string; apiKey?: string }): Promise<string[]> {
  const r = await req<{ models: string[] }>('POST', '/api/settings/models', input)
  return r.models
}

/**
 * Le modèle configuré sait-il lire une image ? Réponse du serveur selon le
 * réglage « Images (vision) » : forcé, jamais, ou détecté auprès du backend.
 * Faux dès que le doute existe — le composer ne propose alors aucune image.
 */
export async function getVision(): Promise<boolean> {
  const r = await req<{ vision: boolean }>('GET', '/api/vision')
  return r.vision === true
}

// ── Préférences d'interface ────────────────────────────────────────────────
// Langue, thème, dernier personnage/conversation, cadrages caméra : le serveur
// fait foi (data/ui.json) pour que les réglages suivent l'utilisateur d'un
// appareil à l'autre. Passer par prefs.ts plutôt que d'appeler ceci en direct.

export function getUiPrefs(): Promise<UiPrefs> {
  return req('GET', '/api/ui')
}

/** Merge superficiel côté serveur : clé absente = inchangée, `null` = supprimée. */
export function putUiPrefs(patch: UiPrefsPatch): Promise<UiPrefs> {
  return req('PUT', '/api/ui', patch)
}

/**
 * Même PUT, mais pour la page qui s'en va (onglet fermé, navigation) : keepalive
 * laisse la requête vivre après la mort du document, là où un fetch normal est
 * tué. Préféré à sendBeacon, qui ne sait pas poser l'en-tête Authorization.
 * Sans retour ni erreur remontée : plus personne ne serait là pour la lire.
 */
export function putUiPrefsOnExit(patch: UiPrefsPatch): void {
  try {
    void fetch('/api/ui', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...authHeaders() },
      body: JSON.stringify(patch),
      keepalive: true,
    }).catch(() => {
      /* la page se ferme : rien à signaler */
    })
  } catch {
    /* fetch déjà indisponible : la préférence est perdue, jamais bloquant */
  }
}

// ── La porte vers Internet ─────────────────────────────────────────────────
// La liste des hôtes bloqués et le journal des accès (server/lib/webDoor.ts).

export function getWebBlocklist(): Promise<WebBlocklistView> {
  return req('GET', '/api/web/blocklist')
}

export function putWebBlocklist(text: string): Promise<WebBlocklistView> {
  return req('PUT', '/api/web/blocklist', { text })
}

export function getWebLog(limit: number, problems: boolean): Promise<{ entries: WebAccessEntry[]; total: number }> {
  return req('GET', `/api/web/log?limit=${encodeURIComponent(String(limit))}${problems ? '&problems=1' : ''}`)
}

export function clearWebLog(): Promise<{ ok: true }> {
  return req('DELETE', '/api/web/log')
}

// ── Personnages ────────────────────────────────────────────────────────────

export function listCharacters(): Promise<CharacterMeta[]> {
  return req('GET', '/api/characters')
}

export function createCharacter(input: {
  name: string
  vrm?: string
  background?: string
  environment?: string
  greeting?: string
  greetings?: string[]
  greetingMode?: GreetingMode
  theme?: string
  /** Famille d'animations de face à face : absent (ou 'overte') = le défaut. */
  animations?: AnimationFamily
  /** Voix du personnage : absent = muet (opt-in strict), voix vide = celle des Réglages. */
  ttsEnabled?: boolean
  ttsVoice?: string
  /** Modèle TTS du personnage : vide/absent = le modèle des Réglages (le serveur reste global). */
  ttsModel?: string
  /** Overrides de génération : absent = réglages globaux (un champ vide retombe dessus). */
  llm?: CharacterLlm
  /** Persona utilisateur épinglée (id de la collection des Réglages) : absent = la persona par défaut. */
  userPersona?: string
  /** Émotions lues après coup : absent = les étiquettes, comme avant. */
  emotionsAfter?: true
  /** Absent = prompt par défaut écrit par le serveur (à partir du nom). */
  systemPrompt?: string
}): Promise<CharacterFull> {
  return req('POST', '/api/characters', input)
}

export function getCharacter(id: string): Promise<CharacterFull> {
  return req('GET', `/api/characters/${encodeURIComponent(id)}`)
}

/**
 * `llm` tolère `null` : c'est le contrat d'effacement (le serveur retire la
 * clé du character.json) — `undefined` signifierait « inchangé », l'inverse.
 */
export function updateCharacter(
  id: string,
  // Omit d'abord : une intersection `Partial<CharacterFull> & { llm?: … | null }`
  // rétrécirait le type de `llm` à l'intersection des deux déclarations
  // (et `null` en sortirait exclu).
  // `emotionsAfter: false` éteint l'option (le serveur retire la clé).
  patch: Partial<Omit<CharacterFull, 'llm' | 'emotionsAfter'>> & { llm?: CharacterLlm | null; emotionsAfter?: boolean },
): Promise<CharacterFull> {
  return req('PUT', `/api/characters/${encodeURIComponent(id)}`, patch)
}

export function deleteCharacter(id: string): Promise<{ ok: true }> {
  return req('DELETE', `/api/characters/${encodeURIComponent(id)}`)
}

/**
 * Pose la photo (vignette) d'un personnage : corps brut, comme le dépôt d'un
 * fond. Le PNG carré est fabriqué côté client — le serveur ne retaille rien.
 * L'URL renvoyée fait foi (elle porte un `?v=` anti-cache).
 */
export async function uploadCharacterPhoto(id: string, png: Blob): Promise<string> {
  let res: Response
  try {
    res = await fetch(`/api/characters/${encodeURIComponent(id)}/photo`, {
      method: 'POST',
      headers: { 'Content-Type': 'image/png', ...authHeaders() },
      body: png,
    })
  } catch {
    throw new ApiError(t('serverUnreachable'), 0)
  }
  // 413 : le corps de la réponse vient d'Express, pas de nous — message clair.
  if (res.status === 413) throw new ApiError(t('photoTooLarge'), 413)
  if (!res.ok) return throwFromResponse(res)
  const { photo } = (await res.json()) as { photo: string }
  return photo
}

/**
 * Nom de fichier annoncé par le serveur : `filename*=UTF-8''…` d'abord (il
 * porte les accents), repli sur `filename="…"`, puis sur le nom fourni.
 */
function filenameFromDisposition(header: string | null, fallback: string): string {
  const raw = header ?? ''
  const utf8 = /filename\*=UTF-8''([^;]+)/i.exec(raw)
  if (utf8) {
    try {
      const decoded = decodeURIComponent(utf8[1].trim())
      // Ni guillemet ni séparateur de chemin : le nom part dans un attribut download.
      if (decoded && !/[\\/"]/.test(decoded)) return decoded
    } catch {
      /* séquence % invalide : on essaie la forme simple */
    }
  }
  const plain = /filename="([^"\\/]+)"/.exec(raw)
  return plain ? plain[1] : fallback
}

/**
 * Télécharge un personnage sous forme de character card : PNG quand il a une
 * image, .json sinon — c'est le SERVEUR qui tranche, et il l'annonce dans ses
 * en-têtes. Comme la sauvegarde, ça passe par fetch (un <a href> ne porterait
 * pas l'en-tête Authorization) puis par un blob.
 */
export async function downloadCharacterCard(id: string, fallbackName: string): Promise<{ blob: Blob; filename: string }> {
  let res: Response
  try {
    res = await fetch(`/api/characters/${encodeURIComponent(id)}/card`, { headers: authHeaders() })
  } catch {
    throw new ApiError(t('serverUnreachable'), 0)
  }
  if (!res.ok) return throwFromResponse(res)
  const type = res.headers.get('content-type') ?? ''
  return {
    blob: await res.blob(),
    filename: filenameFromDisposition(
      res.headers.get('content-disposition'),
      `${fallbackName}.${type.startsWith('image/png') ? 'png' : 'json'}`,
    ),
  }
}

/** Retire la photo d'un personnage (fichier supprimé, clé retirée). */
export function deleteCharacterPhoto(id: string): Promise<{ ok: true }> {
  return req('DELETE', `/api/characters/${encodeURIComponent(id)}/photo`)
}

// ── Chats ──────────────────────────────────────────────────────────────────

export function listChats(charId: string): Promise<ChatMeta[]> {
  return req('GET', `/api/characters/${encodeURIComponent(charId)}/chats`)
}

export function createChat(charId: string, title?: string): Promise<ChatMeta> {
  return req('POST', `/api/characters/${encodeURIComponent(charId)}/chats`, title ? { title } : {})
}

export function getChat(charId: string, chatId: string): Promise<{ meta: ChatMeta; messages: ChatMessage[] }> {
  return req('GET', `/api/characters/${encodeURIComponent(charId)}/chats/${encodeURIComponent(chatId)}`)
}

/**
 * Renomme une conversation. Le titre devient celui VOULU par l'utilisateur
 * (titleCustom) : il n'est plus jamais re-rendu dans la langue de l'interface.
 * Un titre vide est refusé par le serveur (400).
 */
export function renameChat(
  charId: string,
  chatId: string,
  title: string,
): Promise<{ id: string; title: string; titleCustom: true }> {
  return req(
    'PUT',
    `/api/characters/${encodeURIComponent(charId)}/chats/${encodeURIComponent(chatId)}`,
    { title },
  )
}

/** Duplique une conversation en une branche indépendante (même passé, nouvel id). */
export function forkChat(charId: string, chatId: string, title?: string): Promise<ChatMeta> {
  return req(
    'POST',
    `/api/characters/${encodeURIComponent(charId)}/chats/${encodeURIComponent(chatId)}/fork`,
    title ? { title } : {},
  )
}

export function deleteChat(charId: string, chatId: string): Promise<{ ok: true }> {
  return req('DELETE', `/api/characters/${encodeURIComponent(charId)}/chats/${encodeURIComponent(chatId)}`)
}

// ── Activités ────────────────────────────────────────────────────────────────

export interface ActivityInput {
  name: string
  description: string
  modes: ActivityMode[]
  needs: ActivityNeed[]
  rules: string
}

export function listActivities(): Promise<{ activities: ActivityInfo[] }> {
  return req('GET', '/api/activities')
}

export function getActivity(id: string): Promise<ActivityFull> {
  return req('GET', `/api/activities/${encodeURIComponent(id)}`)
}

export function createActivity(input: ActivityInput): Promise<ActivityFull> {
  return req('POST', '/api/activities', input)
}

export function updateActivity(id: string, input: ActivityInput): Promise<ActivityFull> {
  return req('PUT', `/api/activities/${encodeURIComponent(id)}`, input)
}

export function removeActivity(id: string): Promise<{ ok: true }> {
  return req('DELETE', `/api/activities/${encodeURIComponent(id)}`)
}

/** Le personnage autonome peut-il lancer cette activité seul ? */
export function setActivitySolo(id: string, allowed: boolean): Promise<ActivityFull> {
  return req('PUT', `/api/activities/${encodeURIComponent(id)}/solo`, { allowed })
}

/** L'activité en cours d'un personnage ; `playing` : il est en train de jouer son coup. */
export function getCurrentActivity(charId: string): Promise<{ current: CurrentActivity | null; playing: boolean }> {
  return req('GET', `/api/characters/${encodeURIComponent(charId)}/activity`)
}

/** Lance une activité à deux avec ce personnage, dans cette conversation. */
export function startActivity(charId: string, activityId: string, chatId: string): Promise<CurrentActivity> {
  return req('POST', `/api/characters/${encodeURIComponent(charId)}/activity`, { activityId, chatId })
}

export function stopActivity(charId: string): Promise<{ ok: true }> {
  return req('DELETE', `/api/characters/${encodeURIComponent(charId)}/activity`)
}

/** Le coup de l'utilisateur (Fusion à deux) ; celui du personnage suit, côté serveur. */
export function activityMove(charId: string, direction: 'up' | 'down' | 'left' | 'right'): Promise<{ current: CurrentActivity | null; playing: boolean }> {
  return req('POST', `/api/characters/${encodeURIComponent(charId)}/activity/move`, { direction })
}

// ── Tours autonomes ──────────────────────────────────────────────────────────

/** Le côté autonome : quel personnage y vit (un seul ; '' = aucun), ses tours en marche ou non, leur rythme. */
export function getAutonomy(): Promise<AutonomyState> {
  return req('GET', '/api/autonomy')
}

/**
 * Change le côté autonome. `characterId` : un id l'y envoie (tours en marche),
 * '' ramène le personnage autonome du côté simple. `replace` : si un autre y vit
 * déjà, il revient du côté simple (sinon refus autonomousTaken).
 */
export function putAutonomy(patch: { characterId?: string; enabled?: boolean; paceSeconds?: number; replace?: boolean }): Promise<AutonomyState> {
  return req('PUT', '/api/autonomy', patch)
}

/**
 * Journal des tours autonomes d'une conversation : ses dernières entrées, de la
 * plus ancienne à la plus récente (liste vide si aucun tour ne s'y est joué).
 */
export function getTurnLog(charId: string, chatId: string): Promise<{ entries: TurnLogEntry[] }> {
  return req('GET', `/api/characters/${encodeURIComponent(charId)}/chats/${encodeURIComponent(chatId)}/turns`)
}

/**
 * Pouls d'une conversation : la date de son fil et celle de son journal des
 * tours (0 = pas de journal). Deux nombres — de quoi savoir si quelque chose a
 * changé sans rien retélécharger.
 */
export function getChatPulse(charId: string, chatId: string): Promise<{ chat: number; turns: number }> {
  return req('GET', `/api/characters/${encodeURIComponent(charId)}/chats/${encodeURIComponent(chatId)}/pulse`)
}

// ── Statistiques ───────────────────────────────────────────────────────────

// Miroir de CharacterStats (server/api/stats.ts) — type local, shared/types.ts intact.
export interface CharacterStats {
  firstMessageAt: string | null
  totalMessages: number
  totalChats: number
  activeDays: number
  daysTogether: number
}

export function getStats(charId: string): Promise<CharacterStats> {
  return req('GET', `/api/characters/${encodeURIComponent(charId)}/stats`)
}

// ── Mémoire ────────────────────────────────────────────────────────────────

/** Ce que le serveur injectera réellement dans le system prompt (buildMemoryBlock). */
export type MemoryInjection = 'none' | 'full' | 'selective' | 'index-only' | 'capped'

export interface MemoryListing {
  files: MemoryFile[]
  injection: MemoryInjection
  totalChars: number
}

export function listMemory(charId: string): Promise<MemoryListing> {
  return req('GET', `/api/characters/${encodeURIComponent(charId)}/memory`)
}

/** Snapshots de la mémoire (feature « Ranger »), les plus récents d'abord. */
export interface MemoryBackup {
  name: string // horodatage YYYY-MM-DD_HHmmss
  files: number
  chars: number
}

export interface TidyReport {
  ok: true
  before: { files: number; chars: number }
  after: { files: number; chars: number }
  backup: string
}

/**
 * Rangement mémoire : UN appel LLM fusionne/comprime les fichiers (tous les
 * faits conservés), backup automatique d'avant, plan validé en dur côté serveur.
 */
export function tidyMemory(charId: string): Promise<TidyReport> {
  return req('POST', `/api/characters/${encodeURIComponent(charId)}/memory/tidy`, {})
}

/** Rapport de la compression de mémoire (chantier B) : vue compressée, en cache. */
export interface CompressReport {
  ok: true
  files: number
  llmFiles: number // fichiers réellement compressés par le LLM (vérifiés)
  rejected: number // tombés sur le repli sûr (denseEncode) — vérif ou sortie vide
  beforeChars: number // caractères des fichiers de faits (originals)
  afterChars: number // caractères de la vue compressée (cache)
}

/**
 * Compression AGRESSIVE de la mémoire (un appel LLM par fichier de faits +
 * vérifieur déterministe : toute perte de fait dur → repli denseEncode pour ce
 * fichier). Le résultat part en cache : c'est le message SUIVANT qui l'exploite.
 * Les fichiers .md restent INTACTS — la compression est une vue, jamais une
 * écriture ; l'original reste éditable dans le panneau.
 */
export function compressMemory(charId: string): Promise<CompressReport> {
  return req('POST', `/api/characters/${encodeURIComponent(charId)}/memory/compress`, {})
}

export function listMemoryBackups(charId: string): Promise<MemoryBackup[]> {
  return req('GET', `/api/characters/${encodeURIComponent(charId)}/memory/backups`)
}

/** Restaure un snapshot (un snapshot de sécurité de l'état courant est pris d'abord). */
export function restoreMemoryBackup(
  charId: string,
  name: string,
): Promise<{ ok: true; restored: string; backup: string }> {
  return req(
    'POST',
    `/api/characters/${encodeURIComponent(charId)}/memory/backups/${encodeURIComponent(name)}/restore`,
    {},
  )
}

export function createMemoryFile(charId: string, name: string, content: string): Promise<{ ok: true }> {
  return req('POST', `/api/characters/${encodeURIComponent(charId)}/memory`, { name, content })
}

export function updateMemoryFile(charId: string, name: string, content: string): Promise<{ ok: true }> {
  return req('PUT', `/api/characters/${encodeURIComponent(charId)}/memory/${encodeURIComponent(name)}`, { content })
}

export function deleteMemoryFile(charId: string, name: string): Promise<{ ok: true }> {
  return req('DELETE', `/api/characters/${encodeURIComponent(charId)}/memory/${encodeURIComponent(name)}`)
}

/** « Retiens ça » : épingle un passage dans la mémoire du personnage (moments.md). */
export function rememberText(charId: string, text: string): Promise<{ ok: true }> {
  return req('POST', `/api/characters/${encodeURIComponent(charId)}/memory/remember`, { text })
}

// ── Imports ────────────────────────────────────────────────────────────────

export function importCard(name: string, file: Blob): Promise<{ character: CharacterMeta }> {
  return reqRaw(`/api/import/card?name=${encodeURIComponent(name)}`, file)
}

export function importChat(
  characterId: string,
  title: string,
  file: Blob,
): Promise<{ chat: ChatMeta; imported: number }> {
  return reqRaw(
    `/api/import/chat?characterId=${encodeURIComponent(characterId)}&title=${encodeURIComponent(title)}`,
    file,
  )
}

// ── Sauvegarde ─────────────────────────────────────────────────────────────

/** filename="…" annoncé par le serveur, sinon un nom daté construit ici. */
function backupFilename(header: string | null): string {
  // Ni guillemet ni séparateur de chemin : le nom part dans un attribut download.
  const match = /filename="([^"\\/]+)"/.exec(header ?? '')
  if (match) return match[1]
  return `hanami-backup-${new Date().toISOString().slice(0, 10)}.zip`
}

/**
 * Récupère l'archive de sauvegarde (data/ + portraits/). Un simple <a href> ne
 * porterait pas l'en-tête Authorization : le téléchargement passe donc par fetch,
 * puis par un blob côté client.
 */
export async function downloadBackup(): Promise<{ blob: Blob; filename: string }> {
  let res: Response
  try {
    res = await fetch('/api/backup', { headers: authHeaders() })
  } catch {
    throw new ApiError(t('serverUnreachable'), 0)
  }
  if (!res.ok) return throwFromResponse(res)
  return { blob: await res.blob(), filename: backupFilename(res.headers.get('content-disposition')) }
}

/**
 * APERÇU d'une restauration : l'archive part telle quelle, le serveur la lit, la
 * vérifie et rend le diff. AUCUNE écriture n'a lieu — et le `stagedId` rendu
 * désigne CE fichier, déposé côté serveur : la confirmation n'aura donc rien à
 * retéléverser, et portera sur exactement ce que cet aperçu décrit.
 * Le type application/zip est exigé par la route (un type quelconque ouvrirait
 * la porte aux requêtes cross-site « simples »).
 */
export async function previewRestore(file: Blob): Promise<RestorePreview> {
  let res: Response
  try {
    res = await fetch('/api/backup/restore/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/zip', ...authHeaders() },
      body: file,
    })
  } catch {
    throw new ApiError(t('serverUnreachable'), 0)
  }
  if (!res.ok) return throwFromResponse(res)
  return (await res.json()) as RestorePreview
}

/** CONFIRMATION : le serveur pose le filet, puis écrit. Irréversible sans ce filet. */
export function applyRestore(stagedId: string): Promise<RestoreResult> {
  return req('POST', '/api/backup/restore', { stagedId })
}

// ── Assets ─────────────────────────────────────────────────────────────────

export async function getVrmModels(): Promise<string[]> {
  const r = await req<{ models: string[] }>('GET', '/api/vrm-models')
  return r.models
}

export async function getBackgrounds(): Promise<string[]> {
  const r = await req<{ backgrounds: string[] }>('GET', '/api/backgrounds')
  return r.backgrounds
}

/** Décors 3D disponibles (dossier environments/) — liste vide si le dossier est absent. */
export async function getEnvironments(): Promise<string[]> {
  const r = await req<{ environments: string[] }>('GET', '/api/environments')
  return r.environments
}

/**
 * Attribution des décors 3D, lue par le serveur DANS les `.glb` livrés
 * (`asset.extras`) — jamais dans une liste tenue à la main. C'est ce qui rend
 * la CC BY 4.0 des décors visible dans l'app : Réglages → Crédits.
 */
export async function getEnvironmentCredits(): Promise<EnvironmentCredit[]> {
  const r = await req<{ environments: EnvironmentCredit[] }>('GET', '/api/credits/environments')
  return r.environments
}

/** Animations humanoïdes disponibles (dossier vrma/). */
export async function getVrmAnimations(): Promise<string[]> {
  const r = await req<{ animations: string[] }>('GET', '/api/vrm-animations')
  return r.animations
}

/** Type MIME par extension : un fichier choisi n'annonce pas toujours le sien. */
const IMAGE_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
}

/**
 * Dépose une image dans backgrounds/ et renvoie son URL servie. Corps brut +
 * nom d'origine en en-tête (encodé URI) : le serveur nettoie le nom et gère les
 * collisions, l'URL renvoyée est donc la seule vérité.
 */
export async function uploadBackground(file: File): Promise<string> {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? ''
  // Le nom prime : un « .webp » annoncé application/octet-stream doit passer.
  const type = IMAGE_MIME[ext] ?? (Object.values(IMAGE_MIME).includes(file.type) ? file.type : '')
  if (!type) throw new ApiError(t('backgroundFormat'), 0)
  let res: Response
  try {
    res = await fetch('/api/backgrounds', {
      method: 'POST',
      headers: { 'Content-Type': type, 'X-Filename': encodeURIComponent(file.name), ...authHeaders() },
      body: file,
    })
  } catch {
    throw new ApiError(t('serverUnreachable'), 0)
  }
  // 413 : le corps de la réponse vient d'Express, pas de nous — message clair.
  if (res.status === 413) throw new ApiError(t('backgroundTooLarge'), 413)
  if (!res.ok) return throwFromResponse(res)
  const { url } = (await res.json()) as { url: string }
  return url
}

// ── Synthèse vocale ────────────────────────────────────────────────────────

/**
 * Renvoie l'audio de la réponse (le serveur proxifie le serveur TTS configuré).
 * `voice` = la voix du personnage qui parle ; vide/absente, le serveur prend
 * celle des Réglages. `model` = le modèle TTS du personnage (même logique :
 * vide/absent = le modèle des Réglages). Le serveur, lui, est toujours celui
 * de la configuration.
 */
export async function tts(text: string, voice = '', model = ''): Promise<Blob> {
  let res: Response
  try {
    res = await fetch('/api/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders() },
      body: JSON.stringify(
        { text, ...(voice ? { voice } : {}), ...(model ? { model } : {}) },
      ),
    })
  } catch {
    throw new ApiError(t('serverUnreachable'), 0)
  }
  if (!res.ok) return throwFromResponse(res)
  return res.blob()
}

// Miroir de la réponse de GET /api/tts/probe — types locaux, shared/types.ts intact.
export interface TtsVoice {
  id: string
  name: string
}

export interface TtsProbe {
  reachable: boolean
  info?: string
  /** Nom du modèle annoncé par le serveur (GET /models, sinon la racine). */
  model?: string
  voices?: TtsVoice[]
}

/**
 * Sonde le serveur TTS : joignable ? quelles voix propose-t-il ? L'URL passée est
 * celle du champ de réglages, éventuellement pas encore enregistrée — elle prime
 * côté serveur sur la configuration.
 */
export function probeTts(url: string): Promise<TtsProbe> {
  return req('GET', `/api/tts/probe?url=${encodeURIComponent(url)}`)
}

// ── Inspecteur de prompt ───────────────────────────────────────────────────

/**
 * Aperçu du prochain envoi. `systemText` est le texte système COMPLET ;
 * `characterPrompt` et `injected` en sont les deux morceaux (systemText =
 * characterPrompt + injected), pour que l'inspecteur rende le prompt du
 * personnage éditable sur place et laisse les blocs ajoutés par Hanami
 * (mémoire, résumé, scène, heure) en lecture seule.
 */
export function getPromptPreview(
  characterId: string,
  chatId: string,
): Promise<{
  systemText: string
  characterPrompt: string
  injected: string
  payload: object
  tokens: number
  contextSize: number
}> {
  return req(
    'GET',
    `/api/prompt-preview?characterId=${encodeURIComponent(characterId)}&chatId=${encodeURIComponent(chatId)}`,
  )
}

// ── Compaction ─────────────────────────────────────────────────────────────

/** Compacte la conversation (passe mémoire + résumé) — instruction optionnelle façon /compact. */
export function compactChat(
  characterId: string,
  chatId: string,
  instruction = '',
): Promise<{ summary: string; summaryUpto: number; compacted: number }> {
  return req('POST', '/api/chat/compact', { characterId, chatId, instruction })
}

/** Édite un message du chat en place (index = position dans le fichier). */
export function editChatMessage(
  characterId: string,
  chatId: string,
  index: number,
  content: string,
): Promise<{ index: number; message: ChatMessage }> {
  return req('PUT', '/api/chat/message', { characterId, chatId, index, content })
}

/**
 * Retire un message du fil (index = position dans le fichier). Le serveur recale
 * l'épingle et la frontière du résumé de compaction, et renvoie l'épingle telle
 * qu'elle est après coup.
 */
export function deleteChatMessage(
  characterId: string,
  chatId: string,
  index: number,
): Promise<{ index: number; messageCount: number; pinned: number | null }> {
  return req('DELETE', '/api/chat/message', { characterId, chatId, index })
}

/**
 * Change la variante AFFICHÉE d'une réponse (index = position dans le fichier).
 * Le serveur recopie la variante choisie dans le corps du message : le prochain
 * payload, l'export, la voix, la copie et l'émotion la suivent aussitôt.
 */
export function setChatMessageVariant(
  characterId: string,
  chatId: string,
  index: number,
  variant: number,
): Promise<{ index: number; message: ChatMessage }> {
  return req('PUT', '/api/chat/variant', { characterId, chatId, index, variant })
}

/** Épingle un message du chat (ordinal) ou le désépingle (null) — pur affichage. */
export function pinChatMessage(
  characterId: string,
  chatId: string,
  pinned: number | null,
): Promise<{ pinned: number | null }> {
  return req('PUT', '/api/chat/pin', { characterId, chatId, pinned })
}

/** Édite le résumé de compaction ('' = annule la compaction). */
export function updateChatSummary(
  characterId: string,
  chatId: string,
  summary: string,
): Promise<{ summary: string; summaryUpto: number }> {
  return req('PUT', '/api/chat/summary', { characterId, chatId, summary })
}

/** Édite les notes de scène de la conversation ('' = retire le bloc du prompt). */
export function updateChatSceneNotes(
  characterId: string,
  chatId: string,
  sceneNotes: string,
): Promise<{ sceneNotes: string }> {
  return req('PUT', '/api/chat/scene', { characterId, chatId, sceneNotes })
}

// ── Chat streaming (SSE sur fetch) ─────────────────────────────────────────

/**
 * 'open' = le modèle écrit le premier message d'une conversation vide (refusé si elle ne l'est pas).
 * 'impersonate' = le modèle écrit le PROCHAIN message de l'UTILISATEUR (perspective inversée côté
 * serveur) — jamais persisté, le résultat est poussé dans le composer pour être édité avant envoi.
 */
export type ChatMode = 'regenerate' | 'continue' | 'open' | 'impersonate'

export interface StreamChatOptions {
  characterId: string
  chatId: string
  content?: string // requis en mode normal (sauf si des images l'accompagnent), ignoré en regenerate/continue/open
  images?: string[] // data URLs jointes au message courant (modèles à vision)
  mode?: ChatMode
  // /search du composer : force une recherche web sur `content` avant le premier
  // appel au modèle (au lieu de compter sur lui pour décider d'y recourir).
  // Sans effet si mode est défini, ou si la recherche web est indisponible.
  forceSearch?: boolean
  signal: AbortSignal
  onEvent: (ev: ChatEvent) => void
}

export async function streamChat(opts: StreamChatOptions): Promise<void> {
  let res: Response
  try {
    res = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeaders() },
      body: JSON.stringify({
        characterId: opts.characterId,
        chatId: opts.chatId,
        ...(opts.content !== undefined ? { content: opts.content } : {}),
        ...(opts.images && opts.images.length > 0 ? { images: opts.images } : {}),
        ...(opts.mode ? { mode: opts.mode } : {}),
        ...(opts.forceSearch ? { forceSearch: true } : {}),
      }),
      signal: opts.signal,
    })
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e
    throw new ApiError(t('serverUnreachable'), 0)
  }
  if (!res.ok) return throwFromResponse(res)
  if (!res.body) throw new ApiError(t('streamUnavailable'), 0)

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  const emitLines = (chunk: string) => {
    for (const line of chunk.split('\n')) {
      if (!line.startsWith('data: ')) continue
      try {
        opts.onEvent(JSON.parse(line.slice(6)) as ChatEvent)
      } catch (e) {
        console.error('[chat] unreadable SSE event', e)
      }
    }
  }

  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    let idx: number
    while ((idx = buffer.indexOf('\n\n')) !== -1) {
      const chunk = buffer.slice(0, idx)
      buffer = buffer.slice(idx + 2)
      emitLines(chunk)
    }
  }
  buffer += decoder.decode()
  if (buffer.trim()) emitLines(buffer)
}
