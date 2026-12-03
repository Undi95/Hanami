// Tests headless de la compatibilité avec les backends — `npm run test:backend`.
//
// AUCUN modèle : un faux backend sur la boucle locale imite ce que répondent
// llama.cpp (llama-server) et Ollama. Ce qui est prouvé ici :
//   - un niveau de raisonnement que le gabarit du modèle refuse (llama.cpp +
//     Qwen3.8 : « max » lève une exception Jinja, HTTP 500) est dit clairement
//     (code llmReasoningLevelRejected, avec la phrase utile du backend) au lieu
//     d'un bloc d'erreur brut — les autres erreurs restent llmHttpError ;
//   - le niveau part tel quel en reasoning_effort, et « Auto » n'envoie rien ;
//   - la détection des images demande à Ollama (/api/show), puis à llama.cpp
//     (/props, `modalities.vision`), et ne dit « oui » que sur une réponse claire.
//
// Avec HANAMI_LLAMA_URL (ex. http://127.0.0.1:8188/v1, un llama-server lancé à
// part avec un modèle Qwen3.8), deux vérifications de plus contre le VRAI serveur,
// sans génération : le refus de « max » au rendu du gabarit, et /props.
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import type { AddressInfo } from 'node:net'

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'hanami-backend-'))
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
  if (actual !== expected) throw new Error(`${what} : attendu ${JSON.stringify(expected)}, obtenu ${JSON.stringify(actual)}`)
}

// ── Le faux backend ─────────────────────────────────────────────────────────

// Le corps exact d'un refus de llama-server (gabarit de Qwen3.8, niveau « max »).
const JINJA_REFUSAL = JSON.stringify({
  error: {
    code: 500,
    message:
      "\n------------\nWhile executing CallExpression at line 64, column 28 in source:\n...', 'low') %}" +
      String.fromCharCode(0x21b5) +
      "        {{- raise_exception('Unexpected reasoning effort ' ~ reason...\n                                           ^\n" +
      'Error: Jinja Exception: Unexpected reasoning effort max. Supported types are xhigh (default), medium, and low.',
    type: 'server_error',
  },
})

let lastBody: Record<string, unknown> = {}
let props: 'vision' | 'text' | 'none' = 'none'
let show: 'vision' | 'text' | 'none' = 'none'

const server = http.createServer((req, res) => {
  const route = (req.url ?? '/').split('?')[0]
  let raw = ''
  req.on('data', (c: Buffer) => (raw += c.toString('utf8')))
  req.on('end', () => {
    if (route === '/v1/chat/completions') {
      lastBody = JSON.parse(raw) as Record<string, unknown>
      const first = (lastBody.messages as { content?: string }[])[0]?.content
      if (first === 'panne') {
        res.writeHead(500, { 'Content-Type': 'text/plain' }).end('boom')
        return
      }
      if (lastBody.reasoning_effort === 'max') {
        res.writeHead(500, { 'Content-Type': 'application/json' }).end(JINJA_REFUSAL)
        return
      }
      res.writeHead(200, { 'Content-Type': 'text/event-stream' })
      for (const chunk of [
        { choices: [{ delta: { reasoning_content: 'je réfléchis' } }] },
        { choices: [{ delta: { content: 'Bonjour' } }] },
        { choices: [{ delta: {}, finish_reason: 'stop' }] },
      ]) {
        res.write(`data: ${JSON.stringify(chunk)}\n\n`)
      }
      res.end('data: [DONE]\n\n')
    } else if (route === '/props' && props !== 'none') {
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(
        JSON.stringify({ modalities: { vision: props === 'vision', audio: false }, build_info: 'essai' }),
      )
    } else if (route === '/api/show' && req.method === 'POST' && show !== 'none') {
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(
        JSON.stringify({ capabilities: show === 'vision' ? ['completion', 'vision'] : ['completion'] }),
      )
    } else res.writeHead(404, { 'Content-Type': 'text/plain' }).end('File Not Found')
  })
})

async function main(): Promise<void> {
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`

  const { streamChatCompletion, reasoningRefusal } = await import('../server/llm/openai')
  const { probeVision } = await import('../server/api/settings')
  const { DEFAULT_SETTINGS } = await import('../server/config')
  const { CodedError } = await import('../shared/errorCodes')
  type Level = typeof DEFAULT_SETTINGS.thinkingLevel

  const settingsFor = (thinkingLevel: Level, backendUrl = base) => ({ ...DEFAULT_SETTINGS, backendUrl, model: 'essai', thinkingLevel })
  const ask = (thinkingLevel: Level, first = 'Tu es un essai.', backendUrl = base) =>
    streamChatCompletion({
      settings: settingsFor(thinkingLevel, backendUrl),
      messages: [
        { role: 'system', content: first },
        { role: 'user', content: 'Bonjour' },
      ],
      signal: AbortSignal.timeout(20_000),
      onDelta: () => undefined,
    })
  const codedError = async (p: Promise<unknown>): Promise<InstanceType<typeof CodedError>> => {
    try {
      await p
    } catch (e) {
      assert(e instanceof CodedError, `erreur codée attendue, obtenu : ${e instanceof Error ? e.message : String(e)}`)
      return e
    }
    throw new Error('la requête devait échouer')
  }
  const REFUSAL = 'Unexpected reasoning effort max. Supported types are xhigh (default), medium, and low'

  console.log('\nNiveau de raisonnement')

  await check('un niveau refusé par le gabarit est dit clairement, avec la phrase utile du backend', async () => {
    const e = await codedError(ask('max'))
    equal(e.code, 'llmReasoningLevelRejected', 'code')
    equal(e.params?.level, 'max', 'niveau')
    equal(e.params?.detail, REFUSAL, 'phrase du backend')
  })

  await check('une autre erreur du backend reste une erreur HTTP, même avec un niveau posé', async () => {
    const e = await codedError(ask('max', 'panne'))
    equal(e.code, 'llmHttpError', 'code')
    equal(e.params?.status, 500, 'statut')
  })

  await check('un niveau accepté part tel quel ; « Auto » n’envoie rien', async () => {
    const r = await ask('high')
    equal(r.content, 'Bonjour', 'réponse')
    equal(r.thinking, 'je réfléchis', 'raisonnement (reasoning_content de llama.cpp)')
    equal(lastBody.reasoning_effort, 'high', 'niveau envoyé')
    await ask('none')
    equal(lastBody.reasoning_effort, 'none', '« Aucun » envoyé')
    await ask('auto')
    assert(!('reasoning_effort' in lastBody), 'rien envoyé en Auto')
  })

  await check('la phrase utile se retrouve dans du texte brut ou un JSON simple', () => {
    equal(reasoningRefusal('Error: reasoning_effort "max" is not supported'), 'reasoning_effort "max" is not supported', 'texte brut')
    equal(reasoningRefusal(JSON.stringify({ error: 'Invalid reasoning effort: max' })), 'Invalid reasoning effort: max', 'JSON, erreur en texte')
    assert(reasoningRefusal('x'.repeat(2000) + ' reasoning effort').length <= 300, 'plafonnée')
  })

  console.log('\nDétection des images')

  const vision = (model = 'essai', backendUrl = base) => probeVision({ ...DEFAULT_SETTINGS, backendUrl, model })

  await check('llama.cpp : /props dit vision → oui ; sans --mmproj → non ; même sans nom de modèle', async () => {
    show = 'none'
    props = 'vision'
    equal(await vision(), true, 'avec vision')
    equal(await vision(''), true, 'sans nom de modèle')
    props = 'text'
    equal(await vision(), false, 'sans vision')
  })

  await check('Ollama : /api/show répond, et sa réponse prime sur /props', async () => {
    show = 'vision'
    props = 'none'
    equal(await vision(), true, 'capacité vision')
    show = 'text'
    props = 'vision'
    equal(await vision(), false, 'Ollama dit non : non')
  })

  await check('aucune réponse claire → non (rien, ou backend injoignable)', async () => {
    show = 'none'
    props = 'none'
    equal(await vision(), false, 'ni /api/show ni /props')
    equal(await vision('essai', 'http://127.0.0.1:9/v1'), false, 'injoignable')
    equal(await vision('essai', 'pas une adresse'), false, 'adresse invalide')
  })

  const real = process.env.HANAMI_LLAMA_URL
  if (real) {
    console.log(`\nllama-server réel (${real})`)
    await check('le vrai gabarit refuse « max » : dit clairement, sans génération', async () => {
      const e = await codedError(ask('max', 'Tu es un essai.', real))
      equal(e.code, 'llmReasoningLevelRejected', 'code')
      assert(String(e.params?.detail).includes('Supported types'), `phrase : ${e.params?.detail}`)
    })
    await check('le vrai /props est lu (modèle lancé sans --mmproj : pas d’images)', async () => {
      equal(await vision('', real), false, 'vision')
    })
  } else console.log('\n(llama-server réel : non demandé — HANAMI_LLAMA_URL)')
}

main()
  .catch((e) => {
    failures.push(`erreur hors test — ${e instanceof Error ? e.stack ?? e.message : String(e)}`)
  })
  .finally(() => {
    server.closeAllConnections()
    server.close()
    // Chemins garantis ASCII (dossier temporaire, « Jetable ») : rmSync y est sûr.
    fs.rmSync(TMP, { recursive: true, force: true })
    console.log(`\n${passed} réussis, ${failures.length} en échec`)
    for (const f of failures) console.log('  - ' + f)
    // Sortie différée d'un instant : sous Windows, quitter pendant que les
    // connexions de fetch se ferment fait échouer une assertion de libuv
    // (« UV_HANDLE_CLOSING ») et le processus sort en erreur, tests réussis ou non.
    process.exitCode = failures.length ? 1 : 0
    setTimeout(() => process.exit(), 300)
  })
