// Les émotions lues APRÈS COUP — l'option « émotions lues après coup » d'un
// personnage (CharacterMeta.emotionsAfter).
//
// D'habitude, le personnage écrit lui-même une étiquette en tête de réponse
// ([happy]…) : c'est une RÈGLE de son prompt. Avec cette option, on ne lui
// demande rien : une fois sa réponse écrite, Hanami pose À PART au modèle
// chargé la question « quelle émotion dans ce message ? », la réponse forcée à
// l'un des six mots (grammaire de llama.cpp), le raisonnement coupé. Le
// personnage ne voit jamais cette question, et rien n'entre dans sa
// conversation.
//
// Un serveur qui refuse la contrainte (autre backend) est relancé sans elle, et
// sa réponse lue avec indulgence (le premier des six mots, ou un synonyme
// courant). S'il ne répond pas, un petit lexique décide (shared/emotions.ts).
// Une étiquette que le personnage écrirait quand même reste prioritaire.
import { EMOTIONS, type Emotion, type Settings } from '../../shared/types'
import { EMOTION_ALIASES, emotionTagRe, firstEmotionTag, guessEmotion } from '../../shared/emotions'
import { gestureTagRe } from '../../shared/gestures'

/** Ce que la question cite de la réponse : son début suffit, une réponse fleuve ne coûte pas plus cher. */
const TEXT_MAX = 1500
const TIMEOUT_MS = 20_000

/** La grammaire qui force la réponse à l'un des six mots (llama.cpp). */
export const EMOTION_GRAMMAR = 'root ::= ' + EMOTIONS.map((e) => `"${e}"`).join(' | ')

// Synonymes courants qu'un modèle peut répondre malgré la consigne (français
// surtout : un modèle qui parle français peut répondre « joyeuse »).
const ANSWER_SYNONYMS: Record<string, Emotion> = {
  ...EMOTION_ALIASES,
  heureux: 'happy', heureuse: 'happy', joyeux: 'happy', joyeuse: 'happy', contente: 'happy', ravie: 'happy', ravi: 'happy',
  triste: 'sad', malheureux: 'sad', malheureuse: 'sad', peinee: 'sad', peine: 'sad',
  colere: 'angry', fache: 'angry', fachee: 'angry', enerve: 'angry', enervee: 'angry', agace: 'angry', agacee: 'angry',
  surpris: 'surprised', surprise: 'surprised', etonne: 'surprised', etonnee: 'surprised',
  detendu: 'relaxed', detendue: 'relaxed', calme: 'relaxed', apaise: 'relaxed', apaisee: 'relaxed', serein: 'relaxed', sereine: 'relaxed',
  neutre: 'neutral',
}

/** Le texte à juger, sans les balises qu'il pourrait porter. */
function clean(text: string): string {
  return text.replace(emotionTagRe('gi'), ' ').replace(new RegExp(gestureTagRe('').source, 'gi'), ' ').replace(/\s+/g, ' ').trim()
}

/** La question posée à part : le message, et les six mots possibles. */
export function emotionQuestion(text: string): string {
  const cited = text.length > TEXT_MAX ? text.slice(0, TEXT_MAX) + '…' : text
  return `Message: «${cited}»\nWhich emotion does this message show? Answer with one word among: ${EMOTIONS.join(', ')}.`
}

/** La réponse du serveur, lue avec indulgence : le premier des six mots (ou synonyme) qu'elle contient. */
export function parseEmotionAnswer(answer: string): Emotion | null {
  const words = answer
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .split(/[^a-z]+/)
    .filter(Boolean)
  for (const w of words) {
    if ((EMOTIONS as readonly string[]).includes(w)) return w as Emotion
    if (ANSWER_SYNONYMS[w]) return ANSWER_SYNONYMS[w]
  }
  return null
}

/**
 * Pose la question au modèle chargé et rend l'émotion, ou null s'il ne répond
 * pas (injoignable, délai dépassé, réponse illisible). Ne lève jamais.
 */
export async function readEmotionAfter(settings: Settings, text: string, timeoutMs = TIMEOUT_MS): Promise<Emotion | null> {
  const message = clean(text)
  if (!message) return null
  const url = settings.backendUrl.replace(/\/+$/, '') + '/chat/completions'
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (settings.apiKey) headers.Authorization = `Bearer ${settings.apiKey}`
  const body = {
    ...(settings.model ? { model: settings.model } : {}),
    messages: [{ role: 'user', content: emotionQuestion(message) }],
    temperature: 0,
    max_tokens: 8,
    stream: false,
  }
  // D'abord avec la contrainte et sans raisonnement ; refusé (un backend qui ne
  // connaît pas ces champs), une seconde fois sans eux.
  for (const extra of [{ grammar: EMOTION_GRAMMAR, reasoning_effort: 'none' }, {}]) {
    try {
      const r = await fetch(url, { method: 'POST', headers, body: JSON.stringify({ ...body, ...extra }), signal: AbortSignal.timeout(timeoutMs) })
      if (!r.ok) continue
      const json = (await r.json()) as { choices?: { message?: { content?: unknown } }[] }
      const content = json.choices?.[0]?.message?.content
      return typeof content === 'string' ? parseEmotionAnswer(content) : null
    } catch {
      return null // injoignable ou trop lent : pas de seconde tentative
    }
  }
  return null
}

/**
 * L'émotion d'une réponse du personnage : son étiquette s'il en a écrit une ;
 * sinon, avec l'option, la lecture après coup, puis le lexique en repli ; sans
 * l'option, rien (comportement d'origine).
 */
export async function emotionOfReply(character: { emotionsAfter?: true }, settings: Settings, text: string): Promise<Emotion | null> {
  const tagged = firstEmotionTag(text)
  if (tagged) return tagged
  if (character.emotionsAfter !== true) return null
  return (await readEmotionAfter(settings, text)) ?? guessEmotion(clean(text))
}
