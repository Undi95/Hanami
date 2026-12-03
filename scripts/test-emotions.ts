// Tests headless des émotions lues APRÈS COUP — `npm run test:emotions`.
//
// AUCUN vrai modèle : un faux backend OpenAI joue le chat (en flux) et répond à
// la question à part (sans flux), et note tout ce qu'on lui envoie.
//
// Ce qui est prouvé ici : la question part à part, forcée aux six mots, sans
// raisonnement, avec la seule réponse à juger (ni prompt, ni conversation) ; un
// serveur qui refuse la contrainte est relancé sans elle et lu avec indulgence ;
// sans réponse, le lexique décide ; une étiquette écrite reste prioritaire, et
// l'option éteinte ne change rien ; le chat, les tours autonomes et l'édition
// d'un message portent l'émotion lue ; le personnage n'a plus de bloc de gestes ;
// et l'option se garde d'une édition de sa fiche à l'autre.
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import type { AddressInfo } from 'node:net'

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'hanami-emotions-'))
// AVANT tout import du serveur : DATA_DIR se fige au chargement de storage.ts.
process.env.HANAMI_DATA = TMP

let passed = 0
const failures: string[] = []

async function check(name: string, fn: () => void | Promise<void>): Promise<void> {
  try {
    await fn()
    passed++
    console.log(`  ok   ${name}`)
  } catch (e) {
    failures.push(`${name} — ${e instanceof Error ? e.message : String(e)}`)
    console.log(`  FAIL ${name}\n       ${e instanceof Error ? e.message : String(e)}`)
  }
}

function assert(cond: unknown, message: string): asserts cond {
  if (!cond) throw new Error(message)
}

function equal<T>(actual: T, expected: T, what: string): void {
  const a = JSON.stringify(actual)
  const b = JSON.stringify(expected)
  if (a !== b) throw new Error(`${what} : attendu ${b}, obtenu ${a}`)
}

// ── Faux backend : le chat en flux, la question à part sans flux ─────────────

interface Body {
  stream?: boolean
  grammar?: string
  reasoning_effort?: string
  messages: { role: string; content: string }[]
}
const requests: Body[] = []
/** Ce que le chat (en flux) répond, dans l'ordre. */
const chatReplies: string[] = []
/** Ce que la question à part répond : un mot, une erreur HTTP, ou un silence trop long. */
let answer: { word?: string; refuseGrammar?: true; status?: number; hang?: true } = { word: 'happy' }

function sse(delta: unknown, finish: string | null): string {
  return 'data: ' + JSON.stringify({ choices: [{ index: 0, delta, finish_reason: finish }] }) + '\n\n'
}

const backend = http.createServer((req, res) => {
  const chunks: Buffer[] = []
  req.on('data', (c: Buffer) => chunks.push(c))
  req.on('end', () => {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as Body
    requests.push(body)
    if (body.stream) {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' })
      res.write(sse({ content: chatReplies.shift() ?? 'Bonjour.' }, null))
      res.write(sse({}, 'stop'))
      res.end('data: [DONE]\n\n')
      return
    }
    if (answer.hang) return // ne répond jamais : le délai de Hanami doit trancher
    if (answer.status) {
      res.writeHead(answer.status, { 'Content-Type': 'application/json' }).end('{"error":"panne"}')
      return
    }
    if (answer.refuseGrammar && body.grammar) {
      res.writeHead(400, { 'Content-Type': 'application/json' }).end('{"error":"unknown field grammar"}')
      return
    }
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(
      JSON.stringify({ choices: [{ index: 0, message: { role: 'assistant', content: answer.word ?? '' }, finish_reason: 'stop' }] }),
    )
  })
})

async function main(): Promise<void> {
  await new Promise<void>((r) => backend.listen(0, '127.0.0.1', r))
  const port = (backend.address() as AddressInfo).port

  const { loadSettings, saveSettings } = await import('../server/config')
  const storage = await import('../server/lib/storage')
  const reading = await import('../server/lib/emotionReading')
  const auto = await import('../server/lib/autonomous')
  const { buildPayload, chatRouter } = await import('../server/api/chat')
  const express = (await import('express')).default

  saveSettings({ backendUrl: `http://127.0.0.1:${port}/v1`, model: 'faux', memoryEnabled: false })
  const questions = (): Body[] => requests.filter((r) => !r.stream)

  console.log('\nLa question à part')

  await check('la réponse du serveur est lue avec indulgence : un des six mots, ou un synonyme courant', () => {
    equal(reading.parseEmotionAnswer('happy'), 'happy', 'le mot')
    equal(reading.parseEmotionAnswer(' Sad.'), 'sad', 'casse et ponctuation')
    equal(reading.parseEmotionAnswer('Joyeuse !'), 'happy', 'synonyme français')
    equal(reading.parseEmotionAnswer('en colère'), 'angry', 'expression française')
    equal(reading.parseEmotionAnswer('Étonnée'), 'surprised', 'accents')
    equal(reading.parseEmotionAnswer('I would say relaxed'), 'relaxed', 'dans une phrase')
    equal(reading.parseEmotionAnswer('banane'), null, 'rien de connu')
    equal(reading.parseEmotionAnswer(''), null, 'vide')
  })

  await check('elle part forcée aux six mots, sans raisonnement, avec la seule réponse — sans ses balises', async () => {
    answer = { word: 'angry' }
    const avant = requests.length
    equal(await reading.readEmotionAfter(loadSettings(), '[happy] Ça m’énerve [nod] vraiment.'), 'angry', 'émotion lue')
    equal(requests.length, avant + 1, 'une seule question')
    const q = requests[requests.length - 1]
    equal(q.stream, false, 'sans flux')
    equal(q.reasoning_effort, 'none', 'sans raisonnement')
    assert(q.grammar === reading.EMOTION_GRAMMAR && q.grammar.includes('"relaxed"'), 'la grammaire des six mots')
    equal(q.messages.length, 1, 'un seul message : la question')
    assert(q.messages[0].content.includes('Ça m’énerve vraiment.'), 'la réponse à juger est citée')
    assert(!q.messages[0].content.includes('[happy]') && !q.messages[0].content.includes('[nod]'), 'sans ses balises')
  })

  await check('un serveur qui refuse la contrainte est relancé sans elle, et lu avec indulgence', async () => {
    answer = { word: 'Surprised!', refuseGrammar: true }
    const avant = requests.length
    equal(await reading.readEmotionAfter(loadSettings(), 'Quoi, déjà ?'), 'surprised', 'émotion lue')
    equal(requests.length, avant + 2, 'deux essais')
    const second = requests[requests.length - 1]
    assert(second.grammar === undefined && second.reasoning_effort === undefined, 'le second sans la contrainte')
  })

  await check('sans réponse (panne, délai) : null ; l’émotion de la réponse vient alors du lexique', async () => {
    answer = { status: 500 }
    equal(await reading.readEmotionAfter(loadSettings(), 'Merci beaucoup !'), null, 'panne')
    answer = { hang: true }
    const t0 = Date.now()
    equal(await reading.readEmotionAfter(loadSettings(), 'Merci beaucoup !', 300), null, 'délai dépassé')
    assert(Date.now() - t0 < 2000, 'le délai tranche')
    answer = { status: 500 }
    equal(await reading.emotionOfReply({ emotionsAfter: true }, loadSettings(), 'Merci beaucoup !'), 'happy', 'repli : le lexique')
    answer = { word: 'happy' }
  })

  await check('une étiquette écrite reste prioritaire ; l’option éteinte ne pose aucune question', async () => {
    const avant = questions().length
    equal(await reading.emotionOfReply({ emotionsAfter: true }, loadSettings(), '[sad] Je pars.'), 'sad', 'son étiquette')
    equal(await reading.emotionOfReply({}, loadSettings(), 'Je pars, merci !'), null, 'option éteinte : rien')
    equal(questions().length, avant, 'aucune question posée')
  })

  console.log('\nDans Hanami')

  const perso = storage.createCharacter({ name: 'Sans Consigne', vrm: '/vrm/essai.vrm', systemPrompt: '', emotionsAfter: true })
  const fil = storage.createChat(perso.id, 'essai')

  await check('la fiche garde l’option d’une édition à l’autre ; `false` l’éteint ; une valeur fausse est jetée', () => {
    equal(storage.getCharacter(perso.id)?.emotionsAfter, true, 'créée avec')
    storage.updateCharacter(perso.id, { name: 'Sans Consigne' })
    equal(storage.getCharacter(perso.id)?.emotionsAfter, true, 'gardée sans être citée')
    storage.updateCharacter(perso.id, { emotionsAfter: false } as never)
    equal(storage.getCharacter(perso.id)?.emotionsAfter, undefined, 'éteinte')
    storage.updateCharacter(perso.id, { emotionsAfter: true })
    const file = path.join(TMP, 'characters', perso.id, 'character.json')
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'))
    raw.emotionsAfter = 'oui'
    fs.writeFileSync(file, JSON.stringify(raw))
    equal(storage.getCharacter(perso.id)?.emotionsAfter, undefined, 'valeur écrite à la main, jetée')
    storage.updateCharacter(perso.id, { emotionsAfter: true })
  })

  await check('avec l’option, plus de bloc de gestes ; sans elle, il revient', () => {
    assert(!buildPayload(perso.id, fil.id, loadSettings()).injected.includes('## Gestures'), 'pas de gestes demandés')
    storage.updateCharacter(perso.id, { emotionsAfter: false } as never)
    assert(buildPayload(perso.id, fil.id, loadSettings()).injected.includes('## Gestures'), 'les gestes, sans l’option')
    storage.updateCharacter(perso.id, { emotionsAfter: true })
  })

  const app = express()
  app.use(express.json())
  app.use(chatRouter)
  const server = http.createServer(app)
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const done = async (body: unknown): Promise<{ emotion?: string; content: string }> => {
    const r = await fetch(base + '/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    const text = await r.text()
    const ev = text
      .split('\n\n')
      .map((l) => l.replace(/^data: /, ''))
      .filter((l) => l.startsWith('{'))
      .map((l) => JSON.parse(l) as { type: string; message?: { emotion?: string; content: string } })
      .find((e) => e.type === 'done')
    assert(ev?.message, `pas de « done » : ${text.slice(0, 200)}`)
    return ev.message
  }

  try {
    await check('le chat : la réponse porte l’émotion lue, sans rien demander dans la conversation', async () => {
      answer = { word: 'happy' }
      chatReplies.push('Je suis tellement contente de te voir.')
      const avant = requests.length
      const m = await done({ characterId: perso.id, chatId: fil.id, content: 'Coucou !' })
      equal(m.emotion, 'happy', 'émotion du message envoyé')
      equal(storage.readChat(perso.id, fil.id).messages.at(-1)?.emotion, 'happy', 'émotion sauvegardée')
      const chat = requests.slice(avant).find((r) => r.stream)!
      const system = String(chat.messages[0].content)
      assert(!system.includes('emotion tag') && !system.includes('## Gestures'), 'aucune consigne d’émotion dans le prompt du chat')
      const q = requests.slice(avant).find((r) => !r.stream)!
      assert(q.messages[0].content.includes('Je suis tellement contente'), 'la question cite sa réponse')
      assert(!q.messages[0].content.includes('Coucou'), 'mais pas la conversation')
    })

    await check('régénérer et continuer : l’émotion est relue', async () => {
      answer = { word: 'sad' }
      chatReplies.push('Je suis triste ce soir.')
      equal((await done({ characterId: perso.id, chatId: fil.id, mode: 'regenerate' })).emotion, 'sad', 'régénérée')
      answer = { word: 'relaxed' }
      chatReplies.push('Mais ça va mieux maintenant.')
      equal((await done({ characterId: perso.id, chatId: fil.id, mode: 'continue' })).emotion, 'relaxed', 'continuée')
    })

    await check('un message retouché à la main garde l’émotion lue (pas de nouvelle question)', async () => {
      const index = storage.readChat(perso.id, fil.id).messages.length - 1
      const avant = questions().length
      const r = await fetch(base + '/api/chat/message', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ characterId: perso.id, chatId: fil.id, index, content: 'Ça va mieux, vraiment.' }),
      })
      equal(r.status, 200, 'retouché')
      equal(storage.readChat(perso.id, fil.id).messages[index].emotion, 'relaxed', 'émotion gardée')
      equal(questions().length, avant, 'aucune question')
    })
  } finally {
    server.closeAllConnections()
    server.close()
  }

  await check('un tour autonome : son message porte l’émotion lue', async () => {
    saveSettings({ autonomousEnabled: true, autonomousCharacter: perso.id })
    fs.writeFileSync(path.join(TMP, 'ui.json'), JSON.stringify({ activeCharacter: perso.id, activeChat: { [perso.id]: fil.id } }))
    answer = { word: 'surprised' }
    chatReplies.push('Tiens, il pleut déjà ?')
    equal(await auto.runAutonomousTurn(), 'spoke', 'tour joué')
    const m = storage.readChat(perso.id, fil.id).messages.at(-1)
    equal(m?.autonomous, true, 'message du tour')
    equal(m?.emotion, 'surprised', 'émotion lue')
    saveSettings({ autonomousEnabled: false, autonomousCharacter: '' })
  })
}

main()
  .catch((e) => {
    failures.push(`erreur hors test — ${e instanceof Error ? e.stack ?? e.message : String(e)}`)
  })
  .finally(() => {
    backend.closeAllConnections()
    backend.close()
    // Chemins garantis ASCII (dossier temporaire, « Jetable ») : rmSync y est sûr.
    fs.rmSync(TMP, { recursive: true, force: true })
    console.log(`\n${passed} réussis, ${failures.length} en échec`)
    for (const f of failures) console.log('  - ' + f)
    process.exitCode = failures.length ? 1 : 0
    setTimeout(() => process.exit(), 300)
  })
