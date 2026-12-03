// Tests headless des activités — `npm run test:activities`.
//
// AUCUNE donnée réelle, aucun vrai modèle : l'état de Hanami vit dans un dossier
// temporaire jetable (HANAMI_DATA), et le backend est un faux serveur OpenAI
// lancé ici, qui joue un scénario écrit d'avance.
//
// Ce qui est prouvé ici : les règles du jeu Fusion (glisser, fusionner une fois
// par coup, tuile neuve seulement après un coup qui bouge, fin de partie) ; le
// catalogue (activités fournies, les siennes en fichiers texte, fichiers mal
// formés écartés, création, modification, mise de côté) ; les autorisations
// « solo » de l'utilisateur ; ce que le modèle voit (bloc, outils) et ce qu'il
// peut faire (lancer seulement ce qui est autorisé, jouer seulement à son tour) ;
// la partie à deux par l'API, coup du personnage compris (et le coup au hasard
// quand le modèle ne joue pas) ; et que ses tours autonomes attendent pendant
// une activité à deux, mais qu'il lance et joue ses activités solo pendant eux.
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import type { AddressInfo } from 'node:net'

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'hanami-activites-'))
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

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/** Un hasard rejoué : la même suite de nombres à chaque fois. */
function seq(...values: number[]): () => number {
  let i = 0
  return () => values[i++ % values.length]
}

// ── Faux backend OpenAI ─────────────────────────────────────────────────────

interface Step {
  content?: string
  toolCalls?: { name: string; arguments: string }[]
  /** Un coup de Fusion choisi au moment de l'appel : la première direction qui bouge sur le plateau d'alors. */
  pick?: true
}
const script: Step[] = []
let pickMove: () => string = () => 'left'
const requests: { messages: { role: string; content: unknown }[]; tools?: { function: { name: string } }[] }[] = []

function sse(delta: unknown, finish: string | null): string {
  return 'data: ' + JSON.stringify({ choices: [{ index: 0, delta, finish_reason: finish }] }) + '\n\n'
}

const backend = http.createServer((req, res) => {
  const chunks: Buffer[] = []
  req.on('data', (c: Buffer) => chunks.push(c))
  req.on('end', () => {
    requests.push(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'))
    const served = script.shift() ?? { content: '(silence)' }
    const step: Step = served.pick ? { toolCalls: [{ name: 'fusion_move', arguments: JSON.stringify({ direction: pickMove() }) }] } : served
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    if (step.toolCalls) {
      res.write(
        sse(
          {
            tool_calls: step.toolCalls.map((tc, index) => ({
              index,
              id: `call_${requests.length}_${index}`,
              type: 'function',
              function: { name: tc.name, arguments: tc.arguments },
            })),
          },
          null,
        ),
      )
      res.write(sse({}, 'tool_calls'))
    } else {
      res.write(sse({ content: step.content ?? '' }, null))
      res.write(sse({}, 'stop'))
    }
    res.end('data: [DONE]\n\n')
  })
})

async function main(): Promise<void> {
  await new Promise<void>((r) => backend.listen(0, '127.0.0.1', r))
  const port = (backend.address() as AddressInfo).port

  const fusion = await import('../server/lib/fusion')
  const { loadSettings, saveSettings } = await import('../server/config')
  const storage = await import('../server/lib/storage')
  const act = await import('../server/lib/activities')
  const auto = await import('../server/lib/autonomous')
  const { buildPayload } = await import('../server/api/chat')
  const { activitiesRouter } = await import('../server/api/activities')
  const express = (await import('express')).default

  saveSettings({ backendUrl: `http://127.0.0.1:${port}/v1`, model: 'faux', memoryEnabled: false, fileToolsEnabled: false, webSearchEnabled: false })

  console.log('\nLe jeu Fusion')

  await check('une ligne glisse et ses tuiles égales fusionnent, une seule fois par coup', () => {
    equal(fusion.slideLine([2, 2, 2, 2]), { line: [4, 4, 0, 0], gained: 8 }, '2 2 2 2')
    equal(fusion.slideLine([2, 2, 4, 0]), { line: [4, 4, 0, 0], gained: 4 }, 'pas de fusion en chaîne')
    equal(fusion.slideLine([4, 0, 4, 8]), { line: [8, 8, 0, 0], gained: 8 }, 'à travers un vide')
    equal(fusion.slideLine([2, 4, 8, 16]), { line: [2, 4, 8, 16], gained: 0 }, 'rien ne bouge')
    equal(fusion.slideLine([0, 0, 0, 2]), { line: [2, 0, 0, 0], gained: 0 }, 'glisse au bord')
  })

  await check('les quatre directions ; une tuile neuve seulement après un coup qui bouge', () => {
    const base = { cells: [2, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 4, 0, 0, 4], score: 0, moves: 0, over: false }
    // Hasard 0 : la tuile neuve va sur la PREMIÈRE case vide ; 0,99 : sur la dernière.
    const gauche = fusion.move(base, 'left', seq(0, 0.5))
    assert(gauche.moved, 'à gauche, ça bouge')
    equal(gauche.game.cells.slice(0, 4), [4, 2, 0, 0], 'rangée du haut (fusion, puis la tuile neuve)')
    equal(gauche.game.cells.slice(12), [8, 0, 0, 0], 'rangée du bas')
    equal(gauche.game.score, 12, 'score')
    equal(gauche.game.moves, 1, 'coups')
    equal(gauche.game.cells.filter((v) => v !== 0).length, 3, 'une seule tuile neuve')
    const droite = fusion.move(base, 'right', seq(0.99, 0.5))
    equal(droite.game.cells.slice(12), [0, 0, 2, 8], 'à droite (la tuile neuve sur la dernière case vide)')
    const bas = fusion.move({ ...base, cells: [2, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, 'down', seq(0, 0.5))
    equal(bas.game.cells[12], 4, 'en bas, les deux 2 fusionnent')
    const haut = fusion.move({ ...base, cells: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2] }, 'up', seq(0, 0.5))
    equal(haut.game.cells[3], 2, 'en haut')
    const rien = fusion.move({ ...base, cells: [2, 4, 8, 16, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, 'left', seq(0))
    assert(!rien.moved, 'un coup qui ne bouge rien ne compte pas')
    equal(rien.game.moves, 0, 'pas compté')
  })

  await check('la tuile neuve : un 2, ou un 4 une fois sur dix', () => {
    const plein = { cells: [2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], score: 0, moves: 0, over: false }
    const deux = fusion.move(plein, 'right', seq(0, 0.5)).game.cells.filter((v) => v !== 0)
    assert(deux.length === 2 && deux.includes(2), 'un 2')
    const quatre = fusion.move(plein, 'right', seq(0, 0.05)).game.cells
    assert(quatre.includes(4), 'un 4 quand le hasard tombe sous 0,1')
  })

  await check('fin de partie, coups possibles, plateau en texte, partie relue', () => {
    const bloque = [2, 4, 2, 4, 4, 2, 4, 2, 2, 4, 2, 4, 4, 2, 4, 2]
    assert(!fusion.canMove(bloque), 'plus aucun coup')
    assert(fusion.canMove([2, 4, 2, 4, 2, 8, 16, 32, 64, 128, 256, 512, 1024, 2, 4, 8]), 'plein, mais deux tuiles égales l’une sur l’autre : encore un coup')
    assert(fusion.canMove([2, 2, 4, 8, 16, 32, 64, 128, 256, 512, 1024, 2, 4, 8, 16, 32]), 'plein, mais deux tuiles égales côte à côte : encore un coup')
    equal(fusion.legalMoves({ cells: bloque, score: 0, moves: 0, over: true }), [], 'aucun coup possible')
    const jeu = fusion.newGame(seq(0, 0.5, 0.5, 0.5))
    equal(jeu.cells.filter((v) => v !== 0).length, 2, 'une partie neuve : deux tuiles')
    equal(fusion.boardText({ cells: [2, 0, 0, 16, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 4], score: 0, moves: 0, over: false }).split('\n')[0], ' 2  .  . 16', 'texte')
    equal(fusion.normalizeGame({ cells: [3, ...Array(15).fill(0)] }), null, 'une tuile qui n’est pas une puissance de deux')
    equal(fusion.normalizeGame({ cells: [2, 2] }), null, 'mauvaise taille')
    equal(fusion.normalizeGame({ cells: bloque, score: -5, over: false })?.over, true, 'la fin est recalculée')
  })

  console.log('\nLe catalogue')

  await check('les activités fournies, avec ce qui leur manque dans les Réglages', () => {
    const list = act.listActivities(loadSettings())
    equal(list.map((a) => a.id), ['web-reading', 'journal', 'fusion'], 'fournies')
    equal(list.find((a) => a.id === 'web-reading')?.missing, ['webSearch'], 'la recherche web manque')
    equal(list.find((a) => a.id === 'journal')?.missing, ['files'], 'les outils fichiers manquent')
    equal(list.find((a) => a.id === 'fusion')?.modes, ['solo', 'duo'], 'Fusion : solo et à deux')
    assert(list.every((a) => !a.soloAllowed), 'rien n’est autorisé en solo par défaut')
  })

  await check('un fichier d’activité est compris, ou écarté — jamais deviné', () => {
    const ok = act.parseActivityFile('x', '﻿---\nname: Dessiner\ndescription: un dessin\nmodes: duo, solo, n’importe\nneeds: files, rien\n---\nOn dessine.\n')
    equal(ok && { name: ok.name, modes: ok.modes, needs: ok.needs, rules: ok.rules }, { name: 'Dessiner', modes: ['duo', 'solo'], needs: ['files'], rules: 'On dessine.' }, 'compris')
    equal(act.parseActivityFile('x', 'name: Sans en-tête\nrègles'), null, 'sans en-tête')
    equal(act.parseActivityFile('x', '---\nname: Sans mode\n---\nrègles'), null, 'sans mode')
    equal(act.parseActivityFile('x', '---\nname: Sans règles\nmodes: duo\n---\n   '), null, 'sans règles')
  })

  const dir = path.join(TMP, 'activities')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'quiz.md'), act.activityFileText({ name: 'Quiz', description: 'Des questions', modes: ['duo'], needs: [], rules: 'Pose une question.' }))
  fs.writeFileSync(path.join(dir, 'casse.md'), 'pas un en-tête')
  fs.writeFileSync(path.join(dir, 'fusion.md'), act.activityFileText({ name: 'Imposteur', description: '', modes: ['duo'], needs: [], rules: 'x' }))
  fs.writeFileSync(path.join(dir, 'Majuscules.md'), act.activityFileText({ name: 'Mauvais nom', description: '', modes: ['duo'], needs: [], rules: 'x' }))

  await check('les siennes : listées après les fournies ; fichier cassé, nom pris ou mal formé écartés', () => {
    const ids = act.listActivities(loadSettings()).map((a) => a.id)
    equal(ids, ['web-reading', 'journal', 'fusion', 'quiz'], 'liste')
    equal(act.getActivity('fusion', loadSettings())?.name, 'Fusion', 'une fournie ne se remplace pas par un fichier')
  })

  await check('créer, modifier, retirer la sienne (mise de côté, jamais effacée) ; une fournie est protégée', () => {
    const id = act.createActivity({ name: 'Histoire à deux', description: 'Une phrase chacun', modes: ['duo'], needs: [], rules: 'Une phrase chacun.' })
    equal(id, 'histoire-a-deux', 'identifiant')
    equal(act.createActivity({ name: 'Fusion', description: '', modes: ['duo'], needs: [], rules: 'x' }), 'fusion-2', 'pas le nom d’une fournie')
    act.updateActivity(id, { name: 'Histoire', description: 'Une phrase chacun', modes: ['duo', 'solo'], needs: [], rules: 'Une phrase chacun, à tour de rôle.' })
    equal(act.getActivity(id, loadSettings())?.modes, ['duo', 'solo'], 'modifiée')
    act.setSoloAllowed(id, true)
    act.removeActivity(id)
    assert(!act.listActivities(loadSettings()).some((a) => a.id === id), 'retirée de la liste')
    assert(fs.readdirSync(path.join(dir, 'deleted')).some((f) => f.startsWith(`${id}-`)), 'mise de côté')
    assert(!JSON.stringify(JSON.parse(fs.readFileSync(path.join(dir, 'solo-permissions.json'), 'utf8'))).includes(id), 'son autorisation part avec elle')
    let code = ''
    try {
      act.removeActivity('fusion')
    } catch (e) {
      code = (e as { code?: string }).code ?? ''
    }
    equal(code, 'activityBuiltin', 'une fournie ne se retire pas')
  })

  await check('les autorisations solo : seulement pour une activité qui se fait en solo', () => {
    act.setSoloAllowed('fusion', true)
    assert(act.listActivities(loadSettings()).find((a) => a.id === 'fusion')?.soloAllowed, 'autorisée')
    let code = ''
    try {
      act.setSoloAllowed('quiz', true)
    } catch (e) {
      code = (e as { code?: string }).code ?? ''
    }
    equal(code, 'activityModeInvalid', 'une activité à deux ne s’autorise pas en solo')
  })

  console.log('\nCe que le modèle voit et peut faire')

  const perso = storage.createCharacter({ name: 'Joueuse', systemPrompt: "Tu es un personnage d'essai." })
  const fil = storage.createChat(perso.id, 'jeu')
  storage.appendChatMessage(perso.id, fil.id, { role: 'assistant', content: 'Bonjour.', ts: new Date().toISOString() })
  const autre = storage.createCharacter({ name: 'Simple', systemPrompt: "Tu es un autre personnage d'essai." })
  const names = (defs: unknown[]): string[] => defs.map((d) => (d as { function: { name: string } }).function.name)

  await check('le personnage autonome voit les activités qu’il peut lancer ; un autre, rien', () => {
    saveSettings({ autonomousCharacter: perso.id, autonomousEnabled: true })
    equal(names(act.activityToolDefs(perso.id, loadSettings())), ['activity_start'], 'outil pour lui')
    const def = act.activityToolDefs(perso.id, loadSettings())[0] as { function: { parameters: { properties: { id: { enum: string[] } } } } }
    equal(def.function.parameters.properties.id.enum, ['fusion'], 'seulement ce qui est autorisé et possible')
    assert(act.activityBlock(perso.id, loadSettings()).includes('Activities you may start on your own'), 'le bloc les cite')
    equal(act.activityToolDefs(autre.id, loadSettings()), [], 'rien pour un personnage simple')
    equal(act.activityBlock(autre.id, loadSettings()), '', 'pas de bloc pour lui')
    equal(act.activityToolDefs(perso.id, { ...loadSettings(), modelMode: 'simple' }), [], 'mode simple : aucun outil')
    act.setSoloAllowed('fusion', false)
    equal(act.activityToolDefs(perso.id, loadSettings()), [], 'interdite par l’utilisateur : plus proposée')
    assert(!act.activityBlock(perso.id, loadSettings()).includes('fusion'), 'ni citée')
    act.setSoloAllowed('fusion', true)
  })

  await check('il ne lance que ce qui est autorisé, une seule à la fois ; puis il joue, et termine', () => {
    let refus = ''
    try {
      act.executeActivityTool(perso.id, loadSettings(), 'activity_start', { id: 'web-reading' })
    } catch (e) {
      refus = e instanceof Error ? e.message : ''
    }
    assert(refus.includes('cannot be started'), 'non autorisée : refusée')
    const out = act.executeActivityTool(perso.id, loadSettings(), 'activity_start', { id: 'fusion' }, seq(0, 0.5, 0.5, 0.5))
    assert(out.startsWith('Started: Fusion.') && out.includes('Board'), 'lancée, avec le plateau')
    equal(names(act.activityToolDefs(perso.id, loadSettings())), ['activity_stop', 'fusion_move'], 'ses outils pendant l’activité')
    let deux = ''
    try {
      act.executeActivityTool(perso.id, loadSettings(), 'activity_start', { id: 'fusion' })
    } catch (e) {
      deux = e instanceof Error ? e.message : ''
    }
    assert(deux !== '', 'une seule à la fois : une seconde ne démarre pas')
    equal(act.currentActivity(perso.id)?.fusion?.moves, 0, 'la partie en cours n’est pas remplacée')
    const cur = act.currentActivity(perso.id)!
    const legal = fusion.legalMoves({ cells: cur.fusion!.cells, score: 0, moves: 0, over: false })
    const joue = act.executeActivityTool(perso.id, loadSettings(), 'fusion_move', { direction: legal[0] }, seq(0.3, 0.5))
    assert(joue.startsWith(`Moved ${legal[0]}.`), 'un coup joué')
    equal(act.currentActivity(perso.id)?.fusion?.moves, 1, 'compté')
    assert(act.activityBlock(perso.id, loadSettings()).includes('## Current activity: Fusion (on your own)'), 'le bloc de l’activité en cours')
    equal(act.executeActivityTool(perso.id, loadSettings(), 'activity_stop', {}), 'Activity finished.', 'terminée')
    equal(act.currentActivity(perso.id), null, 'plus rien en cours')
  })

  await check('une direction inconnue ou un coup qui ne bouge rien ne change rien', () => {
    act.startActivity(perso.id, 'fusion', 'solo', 'model', loadSettings(), { rng: seq(0, 0.5, 0.5, 0.5) })
    let refus = ''
    try {
      act.executeActivityTool(perso.id, loadSettings(), 'fusion_move', { direction: 'diagonale' })
    } catch (e) {
      refus = e instanceof Error ? e.message : ''
    }
    assert(refus.includes('direction must be'), 'direction inconnue')
    const file = path.join(TMP, 'characters', perso.id, 'activity.json')
    const stored = JSON.parse(fs.readFileSync(file, 'utf8'))
    stored.fusion.game.cells = [2, 4, 8, 16, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
    fs.writeFileSync(file, JSON.stringify(stored))
    const out = act.executeActivityTool(perso.id, loadSettings(), 'fusion_move', { direction: 'left' })
    assert(out.startsWith('That move changes nothing'), 'coup sans effet')
    equal(act.currentActivity(perso.id)?.fusion?.moves, 0, 'pas compté')
  })

  await check('seul, une partie finie termine l’activité', () => {
    const file = path.join(TMP, 'characters', perso.id, 'activity.json')
    const stored = JSON.parse(fs.readFileSync(file, 'utf8'))
    // Une seule case vide ; après le coup à droite, la tuile neuve (un 4) la remplit sans rien laisser à fusionner.
    stored.fusion.game.cells = [2, 4, 2, 4, 4, 2, 4, 2, 2, 4, 2, 4, 8, 16, 32, 0]
    fs.writeFileSync(file, JSON.stringify(stored))
    const out = act.executeActivityTool(perso.id, loadSettings(), 'fusion_move', { direction: 'right' }, seq(0.5, 0.05))
    assert(out.includes('The game is over') && out.includes('activity is finished'), `fin dite : ${out}`)
    equal(act.currentActivity(perso.id), null, 'activité terminée')
  })

  await check('le bloc et les outils partent bien au modèle (buildPayload), pour lui seulement', () => {
    act.stopActivity(perso.id)
    act.startActivity(perso.id, 'fusion', 'solo', 'model', loadSettings(), { rng: seq(0, 0.5, 0.5, 0.5) })
    const { injected, payload } = buildPayload(perso.id, fil.id, loadSettings())
    assert(injected.includes('## Current activity: Fusion'), 'bloc dans le prompt')
    assert(names(payload.tools ?? []).includes('fusion_move'), 'outil offert')
    const autreFil = storage.createChat(autre.id, 'x')
    const pourLAutre = buildPayload(autre.id, autreFil.id, loadSettings())
    assert(!pourLAutre.injected.includes('activity') && !names(pourLAutre.payload.tools ?? []).includes('fusion_move'), 'rien pour un autre personnage')
    act.stopActivity(perso.id)
  })

  console.log('\nÀ deux, par l’API')

  const app = express()
  app.use(express.json())
  app.use(activitiesRouter)
  const server = http.createServer(app)
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const api = async (method: string, url: string, body?: unknown): Promise<{ status: number; json: any }> => {
    const r = await fetch(base + url, { method, headers: body !== undefined ? { 'Content-Type': 'application/json' } : {}, body: body !== undefined ? JSON.stringify(body) : undefined })
    return { status: r.status, json: await r.json() }
  }
  const waitTurn = async (who: 'user' | 'model'): Promise<any> => {
    for (let i = 0; i < 100; i++) {
      const r = await api('GET', `/api/characters/${perso.id}/activity`)
      if (r.json.current?.fusion?.turn === who && !r.json.playing) return r.json.current
      await sleep(30)
    }
    throw new Error(`le tour n'est jamais revenu à ${who}`)
  }

  try {
    await check('le catalogue et les autorisations par l’API', async () => {
      const list = await api('GET', '/api/activities')
      equal(list.json.activities.map((a: { id: string }) => a.id).slice(0, 3), ['web-reading', 'journal', 'fusion'], 'liste')
      equal((await api('PUT', '/api/activities/fusion/solo', { allowed: 'oui' })).json.error, 'badRequest', 'type faux')
      equal((await api('PUT', '/api/activities/fusion/solo', { allowed: false })).json.soloAllowed, false, 'retirée')
      equal((await api('PUT', '/api/activities/fusion/solo', { allowed: true })).json.soloAllowed, true, 'rendue')
      equal((await api('POST', '/api/activities', { name: '', modes: ['duo'], rules: 'x' })).json.error, 'activityInvalid', 'incomplète')
      const cree = await api('POST', '/api/activities', { name: 'Devinettes', description: 'À deux', modes: ['duo'], needs: [], rules: 'Pose une devinette.' })
      equal(cree.status, 201, 'créée')
      equal((await api('GET', `/api/activities/${cree.json.id}`)).json.rules, 'Pose une devinette.', 'relue')
      equal((await api('DELETE', '/api/activities/fusion')).status, 403, 'une fournie ne se retire pas')
      equal((await api('DELETE', `/api/activities/${cree.json.id}`)).status, 200, 'la sienne se retire')
    })

    await check('lancer Fusion à deux : c’est à l’utilisateur de commencer', async () => {
      equal((await api('POST', `/api/characters/${perso.id}/activity`, { activityId: 'fusion', chatId: 'inconnue' })).status, 404, 'conversation inconnue')
      equal((await api('POST', `/api/characters/${perso.id}/activity`, { activityId: 'web-reading', chatId: fil.id })).json.error, 'activityModeInvalid', 'pas à deux')
      const r = await api('POST', `/api/characters/${perso.id}/activity`, { activityId: 'fusion', chatId: fil.id })
      equal(r.json.mode, 'duo', 'à deux')
      equal(r.json.fusion.turn, 'user', 'l’utilisateur commence')
      equal(r.json.by, 'user', 'lancée par l’utilisateur')
    })

    const legalNow = (): string[] => {
      const c = act.currentActivity(perso.id)!
      return fusion.legalMoves({ cells: c.fusion!.cells, score: 0, moves: 0, over: false })
    }
    pickMove = () => legalNow()[0]

    await check('le coup de l’utilisateur, puis celui du personnage (fusion_move), et ses quelques mots dans la conversation', async () => {
      // La mémoire allumée : ses outils existent, mais pour son coup seul le jeu est offert.
      saveSettings({ memoryEnabled: true })
      const avant = storage.readChat(perso.id, fil.id).messages.length
      script.length = 0
      script.push({ pick: true }, { content: 'Joli coup !' })
      const r = await api('POST', `/api/characters/${perso.id}/activity/move`, { direction: legalNow()[0] })
      equal(r.status, 200, 'coup accepté')
      equal(r.json.current.fusion.turn, 'model', 'au personnage de jouer')
      equal(r.json.current.fusion.last.by, 'user', 'le coup de l’utilisateur est noté')
      const fin = await waitTurn('user')
      equal(fin.fusion.last.by, 'model', 'le dernier coup est le sien')
      equal(fin.fusion.last.auto, undefined, 'joué par le modèle, pas au hasard')
      equal(fin.fusion.moves, 2, 'deux coups joués')
      const m = storage.readChat(perso.id, fil.id).messages
      equal(m.length, avant + 1, 'un message dans la conversation')
      equal(m[m.length - 1].content, 'Joli coup !', 'ses mots')
      const directive = requests[requests.length - 2].messages.at(-1)
      assert(String(directive?.content).includes('it is your move'), 'la consigne de son coup part au modèle')
      equal((requests[requests.length - 2].tools ?? []).map((t) => t.function.name), ['fusion_move'], 'le seul outil offert pour son coup')
      saveSettings({ memoryEnabled: false })
    })

    await check('le modèle ne joue pas : Hanami joue un coup au hasard pour lui, et le dit', async () => {
      script.length = 0
      script.push({ content: 'Je regarde le plateau.' }) // ni outil, ni silence
      const avant = storage.readChat(perso.id, fil.id).messages.length
      await api('POST', `/api/characters/${perso.id}/activity/move`, { direction: legalNow()[0] })
      const fin = await waitTurn('user')
      equal(fin.fusion.last.by, 'model', 'joué pour lui')
      equal(fin.fusion.last.auto, true, 'marqué « au hasard »')
      const m = storage.readChat(perso.id, fil.id).messages
      equal(m.length, avant + 1, 'ses mots arrivent dans la conversation')
      equal(m[m.length - 1].content, 'Je regarde le plateau.', 'ses mots')
    })

    await check('il joue avec l’outil ; se taire ne laisse rien dans la conversation', async () => {
      const avant = storage.readChat(perso.id, fil.id).messages.length
      script.length = 0
      script.push({ pick: true }, { content: '(silence)' })
      await api('POST', `/api/characters/${perso.id}/activity/move`, { direction: legalNow()[0] })
      const fin = await waitTurn('user')
      equal(fin.fusion.last.by, 'model', 'son coup est joué')
      equal(fin.fusion.last.auto, undefined, 'par lui')
      equal(storage.readChat(perso.id, fil.id).messages.length, avant, 'silence : rien dans la conversation')
    })

    await check('pas à son tour : refusé ; coup sans effet : refusé ; direction inconnue : refusée', async () => {
      const file = path.join(TMP, 'characters', perso.id, 'activity.json')
      const stored = JSON.parse(fs.readFileSync(file, 'utf8'))
      stored.fusion.turn = 'model'
      fs.writeFileSync(file, JSON.stringify(stored))
      equal((await api('POST', `/api/characters/${perso.id}/activity/move`, { direction: 'left' })).json.error, 'activityNotYourTurn', 'pas son tour')
      let refus = ''
      stored.fusion.turn = 'user'
      fs.writeFileSync(file, JSON.stringify(stored))
      try {
        act.executeActivityTool(perso.id, loadSettings(), 'fusion_move', { direction: 'left' })
      } catch (e) {
        refus = e instanceof Error ? e.message : ''
      }
      assert(refus.includes("user's move"), 'le modèle ne joue pas à la place de l’utilisateur')
      stored.fusion.game.cells = [2, 4, 8, 16, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
      fs.writeFileSync(file, JSON.stringify(stored))
      equal((await api('POST', `/api/characters/${perso.id}/activity/move`, { direction: 'left' })).json.error, 'activityMoveBlocked', 'sans effet')
      equal((await api('POST', `/api/characters/${perso.id}/activity/move`, { direction: 'diagonale' })).json.error, 'badRequest', 'direction inconnue')
    })

    await check('pendant une activité à deux, ses tours autonomes attendent ; terminée, ils reprennent', async () => {
      const issue = await auto.runAutonomousTurn()
      equal(issue, 'playing', 'pas de tour pendant la partie')
      equal((await api('DELETE', `/api/characters/${perso.id}/activity`)).status, 200, 'terminée')
      equal((await api('GET', `/api/characters/${perso.id}/activity`)).json.current, null, 'plus rien en cours')
      script.push({ content: '(silence)' })
      assert((await auto.runAutonomousTurn()) !== 'playing', 'ses tours reprennent')
    })

    await check('pendant un tour autonome, il lance Fusion seul et y joue', async () => {
      script.length = 0
      script.push({ toolCalls: [{ name: 'activity_start', arguments: JSON.stringify({ id: 'fusion' }) }] })
      script.push({ content: '(silence)' })
      const issue = await auto.runAutonomousTurn()
      equal(issue, 'silent', 'tour joué')
      const cur = act.currentActivity(perso.id)
      equal(cur?.by, 'model', 'lancée par lui')
      equal(cur?.mode, 'solo', 'en solo')
      const legal = fusion.legalMoves({ cells: cur!.fusion!.cells, score: 0, moves: 0, over: false })
      script.push({ toolCalls: [{ name: 'fusion_move', arguments: JSON.stringify({ direction: legal[0] }) }] })
      script.push({ content: '(silence)' })
      await auto.runAutonomousTurn()
      equal(act.currentActivity(perso.id)?.fusion?.moves, 1, 'un coup joué pendant son tour')
      const sent = requests[requests.length - 1]
      assert(String(sent.messages[0].content).includes('## Current activity: Fusion (on your own)'), 'il voit la partie dans son prompt')
      act.stopActivity(perso.id)
    })
  } finally {
    server.closeAllConnections()
    server.close()
  }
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
