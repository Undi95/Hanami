// Router personnages : CRUD + chats. Toute la persistance passe par lib/storage.
import express, { Router, type Response } from 'express'
import type { CharacterFull, CharacterLlm, GreetingMode } from '../../shared/types'
import {
  chatMtimeMs,
  createCharacter,
  createChat,
  deleteCharacter,
  deleteChat,
  deletePhoto,
  forkChat,
  getCharacter,
  listCharacters,
  listChats,
  readChat,
  readCharacterImage,
  readTurnLog,
  savePhoto,
  turnLogMtimeMs,
  updateChatHeader,
  updateCharacter,
} from '../lib/storage'
import { buildCardV2, cardDisposition, embedCardInPng, safeCardFileName } from '../lib/cardExport'
// Même reconnaissance d'image que le dépôt d'un fond : un seul sniff dans l'app.
import { sniffFamily } from './assets'
import { httpError, sendJsonError } from '../lib/errors'
import { ErrorCodes } from '../../shared/errorCodes'
import { loadSettings, saveSettings } from '../config'
import { retireWorkspace } from '../tools/fileTools'
import { yieldToUser } from '../lib/turnGate'

export const charactersRouter = Router()
charactersRouter.use(express.json({ limit: '5mb' }))

// Garde-fou du renommage : un titre est une ligne d'interface, pas un roman.
const CHAT_TITLE_MAX_CHARS = 200

/** Variantes d'accueil d'un corps JSON (les entrées non textuelles sont ignorées). */
function greetingsOf(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined
  return value.filter((g): g is string => typeof g === 'string')
}

/** Mode de premier message d'un corps JSON (valeur inconnue → champ ignoré). */
function greetingModeOf(value: unknown): GreetingMode | undefined {
  return value === 'written' || value === 'generated' || value === 'ask' ? value : undefined
}

/** getCharacter sans throw (id invalide → null). */
function findCharacter(id: string): CharacterFull | null {
  try {
    return getCharacter(id)
  } catch {
    return null
  }
}

// ── Personnages ────────────────────────────────────────────────────────────

charactersRouter.get('/api/characters', (_req, res) => {
  try {
    res.json(listCharacters())
  } catch (e) {
    sendJsonError(res, 500, e)
  }
})

charactersRouter.post('/api/characters', (req, res) => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>
    if (typeof body.name !== 'string' || !body.name.trim()) {
      httpError(res, 400, ErrorCodes.fieldNameRequired, { field: 'name' })
      return
    }
    const character = createCharacter({
      name: body.name.trim(),
      vrm: typeof body.vrm === 'string' ? body.vrm : undefined,
      background: typeof body.background === 'string' ? body.background : undefined,
      environment: typeof body.environment === 'string' ? body.environment : undefined,
      greeting: typeof body.greeting === 'string' ? body.greeting : undefined,
      greetings: greetingsOf(body.greetings),
      greetingMode: greetingModeOf(body.greetingMode),
      theme: typeof body.theme === 'string' ? body.theme : undefined,
      // Famille d'animations : valeur reconnue seulement (storage n'écrit la clé
      // que pour 'rocketbox' ; tout le reste, défaut compris, la laisse absente).
      animations: body.animations === 'rocketbox' ? 'rocketbox' : undefined,
      // Voix : `true` explicite seulement (storage n'écrit la clé qu'allumée),
      // et le modèle suit la voix (vide/absent = le modèle global des Réglages).
      ttsEnabled: body.ttsEnabled === true,
      ttsVoice: typeof body.ttsVoice === 'string' ? body.ttsVoice : undefined,
      ttsModel: typeof body.ttsModel === 'string' ? body.ttsModel : undefined,
      // Overrides de génération : tout objet passe tel quel — storage le
      // normalise (normalizeLlm) et n'écrit la clé que si elle porte un champ
      // valide. `null`/absent = aucun override.
      llm: body.llm !== null && typeof body.llm === 'object' && !Array.isArray(body.llm)
        ? (body.llm as CharacterLlm)
        : undefined,
      // Persona épinglée : chaîne non vide seulement (storage la trimme et borne) ;
      // absente = la persona par défaut des Réglages s'applique.
      userPersona: typeof body.userPersona === 'string' ? body.userPersona : undefined,
      // Émotions lues après coup : `true` explicite seulement.
      emotionsAfter: body.emotionsAfter === true,
      // Prompt système dès la création : sans lui, un personnage en accueil
      // « généré » ouvre la conversation AVANT qu'on ait pu lui écrire son
      // caractère — le modèle parle alors sous le prompt par défaut, et le
      // premier message est perdu pour toujours. Champ absent = prompt par
      // défaut (storage), un '' explicite reste un choix de l'appelant.
      systemPrompt: typeof body.systemPrompt === 'string' ? body.systemPrompt : undefined,
    })
    res.json(character)
  } catch (e) {
    sendJsonError(res, 500, e)
  }
})

charactersRouter.get('/api/characters/:id', (req, res) => {
  try {
    const character = findCharacter(req.params.id)
    if (!character) {
      httpError(res, 404, ErrorCodes.characterNotFound, { id: req.params.id })
      return
    }
    res.json(character)
  } catch (e) {
    sendJsonError(res, 500, e)
  }
})

charactersRouter.put('/api/characters/:id', (req, res) => {
  try {
    if (!findCharacter(req.params.id)) {
      httpError(res, 404, ErrorCodes.characterNotFound, { id: req.params.id })
      return
    }
    const body = (req.body ?? {}) as Partial<CharacterFull>
    // Champs d'accueil filtrés : une valeur mal typée est ignorée (le personnage
    // garde les siens) plutôt qu'interprétée comme un effacement.
    const patch: Partial<CharacterFull> = {
      ...body,
      ...(body.greetings !== undefined ? { greetings: greetingsOf(body.greetings) } : {}),
      ...(body.greetingMode !== undefined ? { greetingMode: greetingModeOf(body.greetingMode) } : {}),
      // Voix : booléen STRICT (un « true » textuel ne doit pas allumer une voix),
      // et champ absent = inchangé.
      ...(body.ttsEnabled !== undefined ? { ttsEnabled: body.ttsEnabled === true } : {}),
    }
    res.json(updateCharacter(req.params.id, patch))
  } catch (e) {
    sendJsonError(res, 500, e)
  }
})

charactersRouter.delete('/api/characters/:id', async (req, res) => {
  try {
    if (!findCharacter(req.params.id)) {
      httpError(res, 404, ErrorCodes.characterNotFound, { id: req.params.id })
      return
    }
    // Le personnage autonome supprimé : le côté autonome se vide, ses tours
    // s'arrêtent — et un tour en cours pour lui est abandonné avant que son
    // dossier ne disparaisse.
    if (loadSettings().autonomousCharacter === req.params.id) {
      saveSettings({ autonomousCharacter: '', autonomousEnabled: false })
      await yieldToUser()
    }
    deleteCharacter(req.params.id)
    // Son dossier de travail est mis de côté (jamais effacé) : un personnage
    // recréé sous le même nom ne doit pas hériter de ses notes. Un dossier qui
    // ne se laisse pas déplacer n'empêche pas la suppression.
    try {
      retireWorkspace(loadSettings(), req.params.id)
    } catch (e) {
      console.warn('[characters] dossier de travail non mis de côté :', e instanceof Error ? e.message : String(e))
    }
    res.json({ ok: true })
  } catch (e) {
    sendJsonError(res, 500, e)
  }
})

// ── Export en character card ───────────────────────────────────────────────
// GET /api/characters/:id/card → la card V2 du personnage, PNG si l'on dispose
// d'une image (photo, sinon portrait), .json sinon. Le type et le nom de
// fichier sont annoncés dans les en-têtes : le client télécharge ce qu'on lui
// donne, sans avoir à deviner. C'est l'exact pendant de POST /api/import/card,
// qui sait relire les deux formes.

charactersRouter.get('/api/characters/:id/card', (req, res) => {
  try {
    const character = findCharacter(req.params.id)
    if (!character) {
      httpError(res, 404, ErrorCodes.characterNotFound, { id: req.params.id })
      return
    }
    const json = JSON.stringify(buildCardV2(character), null, 2)
    const base = safeCardFileName(character.name)
    // Image illisible ou pas au format PNG : le .json vaut mieux qu'un échec —
    // il porte exactement les mêmes champs, il n'a que l'image en moins.
    const image = readCharacterImage(character.id)
    const png = image ? embedCardInPng(image, json) : null
    if (png) {
      res.setHeader('Content-Type', 'image/png')
      res.setHeader('Content-Disposition', cardDisposition(base, 'png'))
      res.send(png)
      return
    }
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.setHeader('Content-Disposition', cardDisposition(base, 'json'))
    res.send(json)
  } catch (e) {
    sendJsonError(res, 500, e)
  }
})

// ── Photo (vignette du personnage) ─────────────────────────────────────────
// Corps BRUT, sans multipart (donc sans dépendance), exactement comme le dépôt
// d'un fond dans api/assets.ts. Le raw n'est branché QUE sur cette route : le
// reste du routeur reste en JSON. Type image/* explicite — un type quelconque
// ouvrirait la route aux requêtes cross-site « simples ».
// Le client envoie déjà un PNG carré de 512 px au plus : 8 Mo est large.

charactersRouter.post(
  '/api/characters/:id/photo',
  express.raw({ type: 'image/*', limit: '8mb' }),
  (req, res) => {
    try {
      if (!findCharacter(req.params.id)) {
        httpError(res, 404, ErrorCodes.characterNotFound, { id: req.params.id })
        return
      }
      const buf = req.body as unknown
      if (!Buffer.isBuffer(buf) || buf.length === 0) {
        httpError(res, 400, ErrorCodes.imageBodyRequired)
        return
      }
      // Les octets font foi : un Content-Type complaisant ne prouve rien.
      if (!sniffFamily(buf)) {
        httpError(res, 400, ErrorCodes.notAnImage)
        return
      }
      const photo = savePhoto(req.params.id, buf)
      updateCharacter(req.params.id, { photo })
      res.json({ photo })
    } catch (e) {
      sendJsonError(res, 500, e)
    }
  },
)

charactersRouter.delete('/api/characters/:id/photo', (req, res) => {
  try {
    if (!findCharacter(req.params.id)) {
      httpError(res, 404, ErrorCodes.characterNotFound, { id: req.params.id })
      return
    }
    // La clé d'abord : si l'effacement du fichier échouait après coup, il ne
    // resterait qu'un fichier orphelin — jamais une vignette pointant dans le vide.
    // '' explicite = la clé `photo` disparaît de character.json (photoField).
    updateCharacter(req.params.id, { photo: '' })
    deletePhoto(req.params.id)
    res.json({ ok: true })
  } catch (e) {
    sendJsonError(res, 500, e)
  }
})

// ── Chats ──────────────────────────────────────────────────────────────────

charactersRouter.get('/api/characters/:id/chats', (req, res) => {
  try {
    if (!findCharacter(req.params.id)) {
      httpError(res, 404, ErrorCodes.characterNotFound, { id: req.params.id })
      return
    }
    res.json(listChats(req.params.id))
  } catch (e) {
    sendJsonError(res, 500, e)
  }
})

charactersRouter.post('/api/characters/:id/chats', (req, res) => {
  try {
    if (!findCharacter(req.params.id)) {
      httpError(res, 404, ErrorCodes.characterNotFound, { id: req.params.id })
      return
    }
    const body = (req.body ?? {}) as Record<string, unknown>
    const title = typeof body.title === 'string' ? body.title : undefined
    res.json(createChat(req.params.id, title))
  } catch (e) {
    sendJsonError(res, 500, e)
  }
})

charactersRouter.get('/api/characters/:id/chats/:chatId', (req, res) => {
  try {
    res.json(readChat(req.params.id, req.params.chatId))
  } catch {
    // Fichier absent ou id invalide → 404.
    httpError(res, 404, ErrorCodes.chatNotFound, { id: req.params.chatId })
  }
})

// Renommage : le titre devient celui VOULU par l'utilisateur (titleCustom) — il
// ne sera donc plus jamais re-rendu dans la langue de l'interface. Aucun retour
// au titre automatique n'est exposé : le drapeau ne se retire pas.
charactersRouter.put('/api/characters/:id/chats/:chatId', (req, res) => {
  const body = (req.body ?? {}) as { title?: unknown }
  const title = (typeof body.title === 'string' ? body.title.trim() : '').slice(0, CHAT_TITLE_MAX_CHARS).trim()
  if (!title) {
    httpError(res, 400, ErrorCodes.fieldNameRequired, { field: 'title' })
    return
  }
  try {
    updateChatHeader(req.params.id, req.params.chatId, { title, titleCustom: true })
  } catch {
    // Fichier absent, id invalide ou en-tête illisible → 404.
    httpError(res, 404, ErrorCodes.chatNotFound, { id: req.params.chatId })
    return
  }
  res.json({ id: req.params.chatId, title, titleCustom: true })
})

// Fork : la branche part du même passé que l'original, qui reste intact.
charactersRouter.post('/api/characters/:id/chats/:chatId/fork', (req, res) => {
  if (!findCharacter(req.params.id)) {
    httpError(res, 404, ErrorCodes.characterNotFound, { id: req.params.id })
    return
  }
  // Titre localisé fourni par le client (le serveur ne connaît pas la langue de l'UI).
  const body = (req.body ?? {}) as { title?: unknown }
  const title = typeof body.title === 'string' ? body.title : undefined
  try {
    res.json(forkChat(req.params.id, req.params.chatId, title))
  } catch {
    // Fichier absent, id invalide ou en-tête illisible → 404.
    httpError(res, 404, ErrorCodes.chatNotFound, { id: req.params.chatId })
  }
})

charactersRouter.delete('/api/characters/:id/chats/:chatId', (req, res) => {
  try {
    deleteChat(req.params.id, req.params.chatId)
    res.json({ ok: true })
  } catch (e) {
    sendJsonError(res, 500, e)
  }
})

// ── Tours autonomes ────────────────────────────────────────────────────────

/** Entrées du journal des tours servies d'un coup — les plus récentes. */
const TURN_LOG_PAGE = 200

// Journal des tours d'une conversation (lecture seule), du plus ancien au plus
// récent. Une conversation sans tour autonome répond une liste vide.
charactersRouter.get('/api/characters/:id/chats/:chatId/turns', (req, res) => {
  try {
    if (chatMtimeMs(req.params.id, req.params.chatId) === 0) {
      httpError(res, 404, ErrorCodes.chatNotFound, { id: req.params.chatId })
      return
    }
    res.json({ entries: readTurnLog(req.params.id, req.params.chatId).slice(-TURN_LOG_PAGE) })
  } catch {
    // Id invalide → 404, comme la lecture de la conversation.
    httpError(res, 404, ErrorCodes.chatNotFound, { id: req.params.chatId })
  }
})

// Pouls d'une conversation : deux dates de fichier, rien d'autre. Le client le
// consulte pendant que les tours autonomes sont allumés, pour savoir à peu de
// frais si le fil ou le journal a changé — sans retélécharger la conversation.
charactersRouter.get('/api/characters/:id/chats/:chatId/pulse', (req, res) => {
  try {
    const chat = chatMtimeMs(req.params.id, req.params.chatId)
    if (chat === 0) {
      httpError(res, 404, ErrorCodes.chatNotFound, { id: req.params.chatId })
      return
    }
    res.json({ chat, turns: turnLogMtimeMs(req.params.id, req.params.chatId) })
  } catch {
    httpError(res, 404, ErrorCodes.chatNotFound, { id: req.params.chatId })
  }
})
