// Le coup du personnage dans une activité À DEUX (Fusion) : après chaque coup de
// l'utilisateur, le personnage joue le sien — le modèle choisit sa direction
// avec fusion_move, et peut glisser quelques mots dans la conversation, ou se
// taire. S'il ne joue pas (backend injoignable, outil ignoré, coup qui ne bouge
// rien), Hanami joue un coup au hasard pour lui, et le plateau le dit : la
// partie ne reste jamais bloquée sur son tour.
import { effectiveSettings } from '../config'
import { buildPayload, runToolLoop, toolNamesOf } from '../api/chat'
import { appendChatMessage, getCharacter, readChat } from './storage'
import { currentActivity, playFusion } from './activities'
import { legalMoves, type Rng } from './fusion'
import { isSilence } from './autonomous'
import { streamChatCompletion } from '../llm/openai'
import { createMemorySession } from '../tools/memoryTools'
import { emotionOfReply } from './emotionReading'
import type { ChatMessage } from '../../shared/types'

// Consigne envoyée dans le payload et JAMAIS sauvegardée dans le chat — même
// statut que celle d'un tour autonome.
const DUO_DIRECTIVE =
  '[You are playing Fusion with the user, one move each, and it is your move. Call fusion_move once, with the direction you choose. ' +
  'Then you may add a few words about the game — or answer exactly (silence) to stay quiet.]'

const MOVE_TIMEOUT_MS = 2 * 60_000

// Un coup à la fois par personnage : un second appel pendant le premier ne fait rien.
const playing = new Set<string>()

/** Le personnage est-il en train de jouer son coup ? */
export function isPlaying(characterId: string): boolean {
  return playing.has(characterId)
}

export type ModelMoveOutcome = 'moved' | 'auto' | 'skipped'

/** Joue le coup du personnage, si c'est son tour. Ne lève jamais. */
export async function playModelMove(characterId: string, rng: Rng = Math.random): Promise<ModelMoveOutcome> {
  if (playing.has(characterId)) return 'skipped'
  const before = currentActivity(characterId)
  if (!before?.fusion || before.mode !== 'duo' || before.fusion.turn !== 'model' || before.fusion.over) return 'skipped'
  const character = getCharacter(characterId)
  if (!character) return 'skipped'
  playing.add(characterId)
  try {
    let comment = ''
    const chatId = before.chatId
    try {
      if (chatId) readChat(characterId, chatId) // la conversation de la partie existe-t-elle encore ?
      const settings = effectiveSettings(character)
      if (chatId) {
        const { payload } = buildPayload(characterId, chatId, settings, DUO_DIRECTIVE)
        // Pour son coup, le seul outil offert est celui du jeu.
        const tools = (payload.tools ?? []).filter((t) => toolNamesOf([t]).has('fusion_move'))
        const messages = [...payload.messages]
        const abort = new AbortController()
        const timer = setTimeout(() => abort.abort(), MOVE_TIMEOUT_MS)
        timer.unref()
        try {
          const { last } = await runToolLoop(characterId, settings, messages, 2, toolNamesOf(tools), createMemorySession(), (withTools) =>
            streamChatCompletion({ settings, messages, tools: withTools && tools.length > 0 ? tools : undefined, signal: abort.signal, onDelta: () => {} }),
          )
          comment = last.content.trim()
        } finally {
          clearTimeout(timer)
        }
      }
    } catch (e) {
      console.warn('[activities] coup du personnage :', e instanceof Error ? e.message : String(e))
    }

    // Pas joué : un coup au hasard pour lui, marqué comme tel.
    let outcome: ModelMoveOutcome = 'moved'
    const after = currentActivity(characterId)
    if (after?.fusion && after.mode === 'duo' && after.fusion.turn === 'model' && !after.fusion.over) {
      const legal = legalMoves({ cells: after.fusion.cells, score: after.fusion.score, moves: after.fusion.moves, over: after.fusion.over })
      if (legal.length > 0) {
        playFusion(characterId, 'model', legal[Math.min(legal.length - 1, Math.floor(rng() * legal.length))], rng, true)
        outcome = 'auto'
      }
    }

    // Ses quelques mots, s'il en a dits : dans la conversation de la partie.
    if (chatId && comment && !isSilence(comment)) {
      try {
        const msg: ChatMessage = { role: 'assistant', content: comment, ts: new Date().toISOString() }
        // Étiquette, ou lecture après coup selon l'option du personnage.
        const emotion = await emotionOfReply(character, effectiveSettings(character), comment)
        if (emotion) msg.emotion = emotion
        appendChatMessage(characterId, chatId, msg)
      } catch {
        // conversation supprimée entre-temps : les mots se perdent, le coup reste
      }
    }
    return outcome
  } finally {
    playing.delete(characterId)
  }
}
