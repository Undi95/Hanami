// Tests headless de la porte vers Internet — `npm run test:web-door`.
//
// AUCUN accès à Internet : les pages et le « SearXNG » viennent d'un petit serveur
// lancé ici, sur la boucle locale, comme dans scripts/test-web-open.ts (dont la
// garde d'essai est reprise : la boucle locale passe, le reste reste à la vraie).
//
// Ce qui est prouvé ici : comment la liste des hôtes bloqués est comprise (noms,
// sous-domaines, noms mal formés, adresses sous toutes leurs écritures, plages,
// lignes non comprises, encodages et fins de ligne), que le fichier est relu dès
// qu'il change et qu'un fichier illisible ou trop gros bloque TOUT ; que web_open
// refuse un hôte bloqué sans qu'aucune requête ne parte (nom, adresse, nom qui
// résout vers une adresse bloquée, redirection, page gardée en mémoire) et note
// ses redirections ; que web_search n'appelle pas un moteur bloqué (par son nom,
// son adresse ou une redirection, ni son secours), ne montre pas un résultat
// bloqué quelle que soit l'écriture de son adresse, et garde chaque résultat sur
// une ligne ; que le journal note chaque accès sans identifiants, fragment, valeur
// secrète ni caractère invisible, filtre les refus, se plafonne sans perdre ce qui
// a touché le réseau et se vide ; que l'API des Réglages lit, remplace et valide
// la liste ; et que les erreurs du serveur ne montrent jamais un chemin absolu.
import dns from 'node:dns'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import type { AddressInfo } from 'node:net'
import express from 'express'

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'hanami-web-door-'))
// AVANT tout import du serveur : DATA_DIR se fige au chargement de storage.ts.
process.env.HANAMI_DATA = TMP

// ── Micro-harnais (le même que scripts/test-web-open.ts) ────────────────────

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

const chr = (code: number): string => String.fromCharCode(code)

// ── Le serveur d'essai ──────────────────────────────────────────────────────

const PAGE = '<html><head><title>Essai</title></head><body><p>Une page publique de la porte.</p></body></html>'
const hits: Record<string, number> = {}
let PORT = 0

const server = http.createServer((req, res) => {
  const url = req.url ?? '/'
  const route = url.split('?')[0]
  const query = url.slice(route.length)
  hits[route] = (hits[route] ?? 0) + 1
  if (route === '/page' || route === '/cache' || route === '/cache-nom') res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(PAGE)
  else if (route === '/vers-localhost') res.writeHead(302, { Location: `http://localhost:${PORT}/page` }).end()
  else if (route === '/saut') res.writeHead(302, { Location: '/page?token=jeton-de-saut' }).end()
  else if (route === '/search') {
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(
      JSON.stringify({
        results: [
          { title: 'Bon résultat', url: 'https://bon.example.test/a', content: 'à garder' },
          { title: 'Résultat bloqué', url: 'https://www.mauvais.example.test/b', content: 'à masquer' },
          { title: 'Adresse bloquée', url: 'http://203.0.113.9/c', content: 'à masquer' },
        ],
      }),
    )
  } else if (route === '/redir/search') res.writeHead(302, { Location: `http://127.0.0.1:${PORT}/search${query}` }).end()
  else if (route === '/redir-nom/search') res.writeHead(302, { Location: `http://localhost:${PORT}/search${query}` }).end()
  else if (route === '/norm/search') {
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(
      JSON.stringify({
        results: [
          { title: 'Bon', url: 'https://bon.example.test/a', content: 'ok' },
          { title: 'Sans schéma', url: '//www.mauvais.example.test/x', content: 'à masquer' },
          { title: 'Nu', url: 'mauvais.example.test/y', content: 'à masquer' },
          { title: 'Script', url: 'javascript:alert(1)', content: 'à écarter' },
          { title: `Faux\n2. Injecté${chr(0x2028)}https://x.test`, url: 'https://autre.example.test/z', content: `une${chr(0x2029)}deux${chr(0x200b)}` },
        ],
      }),
    )
  } else if (route === '/panne/search') res.writeHead(500, { 'Content-Type': 'text/plain' }).end('panne')
  else res.writeHead(404, { 'Content-Type': 'text/html' }).end('<p>introuvable</p>')
})

async function main(): Promise<void> {
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  const port = (server.address() as AddressInfo).port
  PORT = port
  const base = `http://127.0.0.1:${port}`

  const door = await import('../server/lib/webDoor')
  const web = await import('../server/tools/webPageTools')
  const search = await import('../server/tools/webSearchTools')
  const errors = await import('../server/lib/errors')
  const { DEFAULT_SETTINGS } = await import('../server/config')
  const { webRouter } = await import('../server/api/web')

  // Garde d'essai : la boucle locale passe (c'est le serveur d'ici), et son port aussi.
  const local = {
    isForbidden: (a: string): boolean => a !== '127.0.0.1' && a !== '::1' && web.isForbiddenAddress(a),
    allowPort: (p: number): boolean => p === port,
    who: 'essai-porte',
  }
  const open = (url: string): Promise<string> => web.executeWebOpenTool({ url }, local)
  const last = () => door.readWebLog(1).entries[0]
  const setList = (text: string): void => door.writeBlocklistText(text)
  const BLOCKED = 'blocked by the person who runs this app'
  const localhostAddresses = (await dns.promises.lookup('localhost', { all: true })).map((a) => a.address)

  console.log('\nLecture de la liste')

  const L = door.parseBlocklist(
    [
      '# un commentaire',
      '',
      'Exemple.COM   # commentaire en fin de ligne',
      '*.joker.test',
      '.point.test',
      'https://colle.test:8443/chemin?q=1',
      'port.test:8080',
      'chemin.test/x/y',
      '[2001:db8::1]',
      '203.0.113.7',
      'bücher.test.',
      '::ffff:198.51.100.2',
      'mauvais nom',
      '*',
      'http://',
    ].join('\n'),
  )

  await check('les noms : casse, joker, point, adresse collée, port, chemin, nom international', () => {
    for (const d of ['exemple.com', 'joker.test', 'point.test', 'colle.test', 'port.test', 'chemin.test', 'xn--bcher-kva.test']) {
      assert(L.domains.has(d), `nom compris : ${d}`)
    }
    equal(L.domains.size, 7, 'nombre de noms')
  })

  await check('les adresses : IPv6 abrégée, IPv4, IPv4 dans une IPv6', () => {
    assert(L.addresses.has('2001:db8::1'), 'IPv6 entre crochets')
    assert(L.addresses.has('203.0.113.7'), 'IPv4')
    equal(L.addresses.size, 3, "nombre d'adresses")
  })

  await check('les lignes non comprises sont notées avec leur numéro, jamais devinées', () => {
    equal(JSON.stringify(L.invalid.map((x) => x.line)), JSON.stringify([13, 14, 15]), 'numéros des lignes')
    equal(L.invalid[0].text, 'mauvais nom', 'texte de la ligne')
  })

  await check('un nom bloque ses sous-domaines, pas un nom qui lui ressemble', () => {
    assert(door.isHostBlocked('exemple.com', L), 'le nom')
    assert(door.isHostBlocked('WWW.Exemple.com.', L), 'un sous-domaine, en majuscules, point final')
    assert(door.isHostBlocked('a.b.joker.test', L), 'sous-domaine profond')
    assert(door.isHostBlocked('joker.test', L), 'le nom du joker lui-même')
    assert(door.isHostBlocked('bücher.test', L), 'nom international, écrit en Unicode')
    assert(!door.isHostBlocked('notexemple.com', L), 'un nom qui finit pareil')
    assert(!door.isHostBlocked('exemple.com.ailleurs.test', L), 'le nom au milieu d’un autre')
  })

  await check('un sous-domaine mal formé d’un nom bloqué reste bloqué (jamais d’issue par un nom non compris)', () => {
    for (const h of ['-x.exemple.com', 'x-.exemple.com', 'a$b.exemple.com', 'a..b.exemple.com', 'a~b.exemple.com', 'x*.exemple.com', '-.bücher.test']) {
      assert(door.isHostBlocked(h, L), `bloqué : ${h}`)
      assert(door.isUrlBlocked(`http://${h}/page`, L) || !URL.canParse(`http://${h}/page`), `adresse bloquée : ${h}`)
    }
    assert(!door.isHostBlocked('-x.ailleurs.test', L), 'un nom mal formé ailleurs ne l’est pas')
  })

  await check('une adresse est bloquée sous toutes ses écritures', () => {
    assert(door.isHostBlocked('203.0.113.7', L), 'IPv4')
    assert(door.isHostBlocked('[2001:db8::1]', L), 'IPv6 entre crochets')
    assert(door.isAddressBlocked('2001:0db8:0:0:0:0:0:1', L), 'IPv6 longue')
    assert(door.isAddressBlocked('198.51.100.2', L), 'IPv4 inscrite sous sa forme IPv6')
    assert(door.isAddressBlocked('::ffff:203.0.113.7', L), 'IPv4 inscrite, atteinte sous sa forme IPv6')
    assert(door.isAddressBlocked('64:ff9b::203.0.113.7', L), 'IPv4 inscrite, atteinte par NAT64')
    assert(door.isAddressBlocked('64:ff9b::cb00:7107', L), 'NAT64 écrit en hexadécimal')
    assert(!door.isAddressBlocked('203.0.113.8', L), 'une autre adresse')
    assert(door.isUrlBlocked('https://sous.exemple.com/page', L), 'une adresse complète')
    assert(!door.isUrlBlocked('pas une adresse', L), 'une adresse illisible')
  })

  await check('une IPv4 inscrite sous une écriture IPv6 (NAT64, plage ::ffff:) bloque l’IPv4 demandée', () => {
    const V = door.parseBlocklist(['64:ff9b::192.0.2.1', '::ffff:192.0.2.128/121'].join('\n'))
    assert(door.isAddressBlocked('192.0.2.1', V), 'NAT64 inscrite')
    assert(door.isAddressBlocked('192.0.2.200', V), 'plage ::ffff: inscrite')
    assert(!door.isAddressBlocked('192.0.2.2', V), 'une autre adresse')
  })

  const R = door.parseBlocklist(
    ['203.0.113.0/24', '2001:db8:abcd::/48', '[2001:db8:ff::]/40', '198.51.100.7/chemin', '10.0.0.0/33', '198.51.100/24', '::/129'].join('\n'),
  )

  await check('les plages : IPv4 et IPv6, sous toutes leurs écritures ; une plage impossible est signalée', () => {
    equal(R.ranges.length, 3, 'plages comprises')
    assert(door.isAddressBlocked('203.0.113.200', R), 'dans la plage IPv4')
    assert(!door.isAddressBlocked('203.0.114.1', R), 'hors de la plage IPv4')
    assert(door.isAddressBlocked('::ffff:203.0.113.9', R), 'IPv4 de la plage, écrite en IPv6')
    assert(door.isAddressBlocked('64:ff9b::203.0.113.9', R), 'IPv4 de la plage, par NAT64')
    assert(door.isAddressBlocked('2001:db8:abcd:12::5', R), 'dans la plage IPv6')
    assert(door.isAddressBlocked('2001:db8:ff:1::1', R), 'plage IPv6 entre crochets')
    assert(!door.isAddressBlocked('2001:db8:abce::1', R), 'hors de la plage IPv6')
    assert(door.isHostBlocked('203.0.113.50', R), 'une adresse demandée en chiffres')
    assert(R.addresses.has('198.51.100.7'), 'une adresse suivie d’un chemin garde l’adresse')
    equal(JSON.stringify(R.invalid.map((x) => x.line)), JSON.stringify([5, 6, 7]), 'plages impossibles signalées')
  })

  await check('une écriture numérique que l’analyseur relirait comme une autre adresse est signalée', () => {
    const N = door.parseBlocklist(['198.51.100', '203.000.113.010', '0x7f.1', '127.1', '1.2.3.4.', '2130706433'].join('\n'))
    equal(JSON.stringify(N.invalid.map((x) => x.line)), JSON.stringify([1, 2, 3, 4, 6]), 'lignes signalées')
    assert(N.addresses.has('1.2.3.4') && N.addresses.size === 1, 'une IPv4 avec point final reste elle-même')
    equal(N.domains.size, 0, 'aucun nom deviné')
  })

  await check('toutes les fins de ligne séparent les entrées', () => {
    const F = door.parseBlocklist(['a.test', 'b.test', 'c.test', 'd.test', 'e.test'].join('\r') + '\r\n' + ['f.test', 'g.test'].join(chr(0x2028)) + chr(0x2029) + 'h.test')
    equal(F.domains.size, 8, 'entrées comprises')
    equal(F.invalid.length, 0, 'aucune ligne non comprise')
  })

  await check('une longue ligne de « # » se lit en un instant', () => {
    const t0 = Date.now()
    door.parseBlocklist('#'.repeat(200_000) + chr(0x2028) + 'x'.repeat(50_000) + '#'.repeat(5_000))
    assert(Date.now() - t0 < 1000, `trop lent : ${Date.now() - t0} ms`)
  })

  console.log('\nLe fichier')

  await check('pas de fichier : rien n’est bloqué ; écrit : il est lu ; changé : il est relu', () => {
    assert(!door.isHostBlocked('relu.test'), 'aucun fichier')
    setList('relu.test\n')
    assert(door.isHostBlocked('relu.test'), 'fichier écrit')
    setList('autre-chose.test\n# plus long pour changer la taille\n')
    assert(!door.isHostBlocked('relu.test'), 'ancien nom débloqué')
    assert(door.isHostBlocked('autre-chose.test'), 'nouveau nom bloqué')
    equal(door.readBlocklistText(), 'autre-chose.test\n# plus long pour changer la taille\n', 'texte gardé tel quel')
  })

  await check('le cachet de la liste change dès qu’elle change, même à taille égale', () => {
    const a = door.blocklistStamp()
    setList('aaaa.test\n')
    const b = door.blocklistStamp()
    setList('bbbb.test\n')
    const c = door.blocklistStamp()
    assert(a !== b && b !== c, `cachets : ${a} / ${b} / ${c}`)
    equal(door.blocklistStamp(), c, 'stable tant que rien ne change')
  })

  await check('UTF-8 avec marque, UTF-16 avec marque (petit et grand boutiste) : lus', () => {
    const texte = 'premier.test\nbücher-deux.test\n'
    const le = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(texte, 'utf16le')])
    const be = Buffer.from(le)
    be.swap16()
    for (const [nom, octets] of [
      ['UTF-8 + marque', Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(texte, 'utf8')])],
      ['UTF-16 LE', le],
      ['UTF-16 BE', be],
    ] as const) {
      equal(door.decodeListFile(octets), texte, `${nom} : texte décodé`)
      fs.writeFileSync(door.BLOCKLIST_FILE, octets)
      assert(door.isHostBlocked('premier.test'), `${nom} : la première entrée`)
      assert(door.isHostBlocked('bücher-deux.test'), `${nom} : le nom international`)
      equal(door.blocklistView().invalid.length, 0, `${nom} : aucune ligne non comprise`)
      fs.rmSync(door.BLOCKLIST_FILE)
    }
  })

  await check('un fichier qui n’est pas du texte (octet nul, UTF-16 sans marque) bloque TOUT', () => {
    fs.writeFileSync(door.BLOCKLIST_FILE, Buffer.from('premier.test\n', 'utf16le'))
    assert(door.isHostBlocked('nimporte-quoi.test'), 'bloqué')
    assert(door.blocklistView().unreadable, 'les Réglages le disent')
    fs.rmSync(door.BLOCKLIST_FILE)
  })

  await check('un fichier trop gros ou illisible bloque TOUT', () => {
    fs.writeFileSync(door.BLOCKLIST_FILE, 'x'.repeat(door.BLOCKLIST_MAX_BYTES + 1))
    assert(door.isHostBlocked('nimporte-quoi.test'), 'trop gros : bloqué')
    assert(door.blocklistView().unreadable, 'les Réglages le disent')
    equal(door.blocklistView().text, '', 'le texte trop gros n’est pas renvoyé')
    fs.rmSync(door.BLOCKLIST_FILE)
    fs.mkdirSync(door.BLOCKLIST_FILE)
    assert(door.isHostBlocked('nimporte-quoi.test'), 'un dossier à sa place : bloqué')
    fs.rmdirSync(door.BLOCKLIST_FILE)
    assert(!door.isHostBlocked('nimporte-quoi.test'), 'plus de fichier : plus rien de bloqué')
  })

  console.log('\nweb_open et la liste')

  await check('sans liste, la page est lue et l’accès noté', async () => {
    setList('')
    const out = await open(base + '/page')
    assert(out.includes('Une page publique'), 'page lue')
    const e = last()
    equal(e.kind, 'open', 'type')
    equal(e.outcome, 'ok', 'résultat')
    equal(e.who, 'essai-porte', 'qui')
    equal(e.count, 1, 'partie lue')
  })

  await check('une redirection est notée, adresse nettoyée', async () => {
    setList('')
    const out = await open(base + '/saut')
    assert(out.includes('Une page publique'), 'page lue')
    const detail = last().detail ?? ''
    assert(detail.includes('redirected:') && detail.includes('/page'), `détail : ${detail}`)
    assert(!detail.includes('jeton-de-saut'), `jeton masqué : ${detail}`)
  })

  await check('une adresse bloquée est refusée sans qu’aucune requête ne parte', async () => {
    setList('127.0.0.1\n')
    const avant = hits['/page'] ?? 0
    const out = await open(base + '/page')
    assert(out.includes(BLOCKED), `refusée : ${out}`)
    equal(hits['/page'] ?? 0, avant, 'aucune requête')
    equal(last().outcome, 'blocked', 'noté bloqué')
  })

  await check('une plage bloquée est refusée sans qu’aucune requête ne parte', async () => {
    setList('127.0.0.0/8\n::1/128\n')
    const avant = hits['/page'] ?? 0
    const out = await open(base + '/page')
    assert(out.includes(BLOCKED), `refusée : ${out}`)
    equal(hits['/page'] ?? 0, avant, 'aucune requête')
  })

  await check('un nom bloqué est refusé avant toute résolution', async () => {
    setList('localhost\n')
    const avant = hits['/page'] ?? 0
    const out = await open(`http://localhost:${port}/page`)
    assert(out.includes(BLOCKED), `refusé : ${out}`)
    equal(hits['/page'] ?? 0, avant, 'aucune requête')
  })

  await check('un nom qui résout vers une adresse bloquée est refusé au moment de la connexion', async () => {
    setList(localhostAddresses[0] + '\n')
    const avant = hits['/page'] ?? 0
    const out = await open(`http://localhost:${port}/page`)
    assert(out.includes(BLOCKED), `refusé : ${out}`)
    equal(hits['/page'] ?? 0, avant, 'aucune requête')
  })

  await check('une redirection vers un hôte bloqué est refusée, et notée', async () => {
    setList('localhost\n')
    const avant = hits['/page'] ?? 0
    const avantRedir = hits['/vers-localhost'] ?? 0
    const out = await open(base + '/vers-localhost')
    assert(out.includes(BLOCKED), `refusée : ${out}`)
    equal(hits['/vers-localhost'] ?? 0, avantRedir + 1, 'le premier saut a eu lieu')
    equal(hits['/page'] ?? 0, avant, 'le second, non')
    assert(last().detail?.includes(`localhost:${port}/page`), `saut noté : ${last().detail}`)
  })

  await check('une page gardée en mémoire n’est plus servie une fois son hôte bloqué', async () => {
    setList('')
    assert((await open(base + '/cache')).includes('Une page publique'), 'première lecture')
    const lu = hits['/cache'] ?? 0
    setList('127.0.0.1\n')
    const out = await open(base + '/cache')
    assert(out.includes(BLOCKED), `refusée : ${out}`)
    equal(hits['/cache'] ?? 0, lu, 'pas de nouvelle requête')
    equal(last().outcome, 'blocked', 'noté bloqué')
  })

  await check('une page gardée en mémoire, lue par son nom, n’est plus servie une fois son ADRESSE bloquée', async () => {
    setList('')
    const ouverte = await open(`http://localhost:${port}/cache-nom`)
    assert(ouverte.includes('Une page publique'), `première lecture : ${ouverte}`)
    const lu = hits['/cache-nom'] ?? 0
    setList(localhostAddresses.join('\n') + '\n')
    const out = await open(`http://localhost:${port}/cache-nom`)
    assert(out.includes(BLOCKED), `refusée : ${out}`)
    equal(hits['/cache-nom'] ?? 0, lu, 'pas de nouvelle requête')
  })

  await check('un sous-domaine d’un nom bloqué est refusé, sans réseau', async () => {
    setList('example.invalid\n')
    const out = await web.executeWebOpenTool({ url: 'http://sous.example.invalid/page' }, { who: 'essai-porte' })
    assert(out.includes(BLOCKED), `refusé : ${out}`)
    const malforme = await web.executeWebOpenTool({ url: 'http://-x.example.invalid/page' }, { who: 'essai-porte' })
    assert(malforme.includes(BLOCKED), `nom mal formé refusé : ${malforme}`)
  })

  await check('les identifiants d’une adresse refusée ne sont jamais notés', async () => {
    setList('')
    await web.executeWebOpenTool({ url: 'http://qui:secret@hote.invalid/' }, { who: 'essai-porte' })
    const e = last()
    equal(e.outcome, 'refused', 'refusée')
    assert(!e.target.includes('secret') && !e.target.includes('qui'), `cible sans identifiants : ${e.target}`)
  })

  console.log('\nweb_search et la liste')

  const settings = { ...DEFAULT_SETTINGS, webSearchEnabled: true, webSearchEngine: 'searxng' as const, webSearchUrl: base }

  await check('un résultat qui mène à un hôte bloqué n’est pas montré', async () => {
    setList('mauvais.example.test\n203.0.113.9\n')
    const out = await search.executeWebSearchTool(settings, { query: 'essai de la porte', count: 5 }, 'essai-porte')
    assert(out.includes('bon.example.test'), 'le bon résultat')
    assert(!out.includes('mauvais.example.test') && !out.includes('203.0.113.9'), 'les résultats bloqués')
    assert(out.includes('2 results hidden'), `le modèle sait qu’il en manque : ${out}`)
    const e = last()
    equal(e.kind, 'search', 'type')
    equal(e.outcome, 'ok', 'résultat')
    equal(e.count, 1, 'résultats rendus')
    equal(e.engine, 'searxng', 'moteur')
    equal(e.target, 'essai de la porte', 'recherche notée')
  })

  await check('un résultat est jugé sous la forme montrée : « //hôte », « hôte/… », autre schéma écarté, une ligne chacun', async () => {
    setList('mauvais.example.test\n')
    const out = await search.executeWebSearchTool({ ...settings, webSearchUrl: base + '/norm' }, { query: 'formes', count: 5 }, 'essai-porte')
    assert(!out.includes('mauvais.example.test'), `aucune forme du nom bloqué : ${out}`)
    assert(!out.includes('javascript:'), 'pas d’autre schéma')
    assert(out.includes('2 results hidden'), `deux masqués : ${out}`)
    assert(out.includes('Faux 2. Injecté https://x.test') && !out.includes('\n2. Injecté'), `titre sur une ligne : ${out}`)
    assert(out.includes('une deux') && !out.includes(chr(0x2029)) && !out.includes(chr(0x200b)), 'extrait sur une ligne, sans invisible')
  })

  await check('tous les résultats bloqués : aucun résultat, noté « sans résultat »', async () => {
    setList('example.test\n203.0.113.9\n')
    const out = await search.executeWebSearchTool(settings, { query: 'tout bloqué' }, 'essai-porte')
    assert(out.includes('No web results found'), out)
    equal(last().outcome, 'empty', 'noté sans résultat')
  })

  await check('un moteur bloqué n’est pas appelé', async () => {
    setList('127.0.0.1\n')
    const avant = hits['/search'] ?? 0
    const out = await search.executeWebSearchTool(settings, { query: 'moteur bloqué' }, 'essai-porte')
    assert(out.includes('Web search is not available'), out)
    equal(hits['/search'] ?? 0, avant, 'aucune requête au moteur')
    equal(last().outcome, 'blocked', 'noté bloqué')
  })

  await check('un moteur dont le NOM résout vers une adresse bloquée n’est pas appelé, et pas de secours', async () => {
    setList(localhostAddresses.join('\n') + '\nhtml.duckduckgo.com\n')
    const avant = hits['/search'] ?? 0
    const out = await search.executeWebSearchTool({ ...settings, webSearchUrl: `http://localhost:${port}` }, { query: 'adresse du moteur' }, 'essai-porte')
    assert(out.includes('Web search is not available') && out.includes('localhost'), out)
    equal(hits['/search'] ?? 0, avant, 'aucune requête au moteur')
    const e = last()
    equal(e.outcome, 'blocked', 'noté bloqué')
    equal(e.engine, 'searxng', 'aucun secours tenté')
  })

  await check('les redirections d’un moteur sont suivies et notées', async () => {
    setList('')
    const out = await search.executeWebSearchTool({ ...settings, webSearchUrl: base + '/redir' }, { query: 'saut du moteur', count: 5 }, 'essai-porte')
    assert(out.includes('bon.example.test'), out)
    assert(last().detail?.includes('redirected:') && last().detail?.includes('/search'), `détail : ${last().detail}`)
  })

  await check('une redirection du moteur vers un hôte bloqué n’est pas suivie', async () => {
    setList('localhost\nhtml.duckduckgo.com\n')
    const avant = hits['/search'] ?? 0
    const out = await search.executeWebSearchTool({ ...settings, webSearchUrl: base + '/redir-nom' }, { query: 'saut bloqué' }, 'essai-porte')
    assert(out.includes('Web search is not available'), out)
    equal(hits['/search'] ?? 0, avant, 'le saut n’a pas eu lieu')
    const e = last()
    equal(e.outcome, 'blocked', 'noté bloqué')
    assert(e.detail?.includes(`localhost:${port}/search`), `saut noté : ${e.detail}`)
  })

  await check('SearXNG en panne et DuckDuckGo bloqué : pas de secours', async () => {
    setList('html.duckduckgo.com\n')
    const enPanne = { ...settings, webSearchUrl: base + '/panne' }
    const out = await search.executeWebSearchTool(enPanne, { query: 'secours bloqué' }, 'essai-porte')
    assert(out.includes('Web search is not available') && out.includes('html.duckduckgo.com'), out)
    const e = last()
    equal(e.outcome, 'blocked', 'noté bloqué')
    assert(e.detail?.includes('fallback'), `détail : ${e.detail}`)
  })

  await check('un moteur configuré avec des identifiants : ni le modèle ni le journal ne les voient', async () => {
    setList('html.duckduckgo.com\n')
    const avecSecret = { ...settings, webSearchUrl: `http://moi:motdepasse@127.0.0.1:${port}/panne` }
    const avertir = console.warn
    const vus: string[] = []
    console.warn = (...a: unknown[]) => void vus.push(a.map(String).join(' '))
    try {
      const out = await search.executeWebSearchTool(avecSecret, { query: 'identifiants du moteur' }, 'essai-porte')
      assert(!out.includes('motdepasse'), `texte du modèle : ${out}`)
    } finally {
      console.warn = avertir
    }
    assert(!JSON.stringify(last()).includes('motdepasse'), `journal : ${JSON.stringify(last())}`)
    assert(vus.every((v) => !v.includes('motdepasse')), `console : ${vus.join(' | ')}`)
  })

  console.log('\nLe journal')

  await check('ni caractères de contrôle, de format ou invisibles, ni séparateurs de ligne, ni identifiants', () => {
    door.clearWebLog()
    const invisibles = [0x2028, 0x202e, 0x200b, 0x200e, 0xfeff, 0x2066, 0x00ad, 0x0085]
    door.logWebAccess({ kind: 'search', target: `une${invisibles.map(chr).join('x')}\nligne`, outcome: 'ok' })
    door.logWebAccess({ kind: 'open', target: 'https://a:b@x.test/p', outcome: 'ok', detail: 'final address https://c:d@y.test/q' })
    const [ouverte, cherchee] = door.readWebLog(10).entries
    for (const ch of cherchee.target) {
      const c = ch.codePointAt(0) ?? 0
      assert(c >= 0x20 && !invisibles.includes(c), `caractère ${c.toString(16)} gardé`)
    }
    equal(ouverte.target, 'https://x.test/p', 'adresse sans identifiants')
    assert(!ouverte.detail?.includes('c:d'), `détail sans identifiants : ${ouverte.detail}`)
  })

  await check('ni fragment, ni valeur de paramètre secret, dans la cible comme dans le détail, quel que soit le type', () => {
    door.logWebAccess({
      kind: 'open',
      target: 'https://x.test/p?q=garde&api_key=CLE1&Token=CLE2&access%5Ftoken=CLE3#access_token=CLE4',
      outcome: 'ok',
      detail: 'redirected: https://y.test/?password=CLE5&x=1',
    })
    const o = door.readWebLog(1).entries[0]
    assert(o.target.includes('q=garde') && o.target.includes('api_key=***'), `cible : ${o.target}`)
    for (const s of ['CLE1', 'CLE2', 'CLE3', 'CLE4', 'CLE5']) assert(!JSON.stringify(o).includes(s), `${s} noté : ${JSON.stringify(o)}`)
    door.logWebAccess({ kind: 'search', target: 'voir https://u:CLE6@z.test/?token=CLE7', outcome: 'failed', detail: 'échec https://u:CLE8@z.test/?sig=CLE9' })
    const s = door.readWebLog(1).entries[0]
    for (const k of ['CLE6', 'CLE7', 'CLE8', 'CLE9']) assert(!JSON.stringify(s).includes(k), `${k} noté : ${JSON.stringify(s)}`)
  })

  await check('une adresse illisible perd quand même tout ce qui précède « @ »', () => {
    for (const t of ['http://moi:mot/de/passe@hote.test/', '//moi:secret@hote.test/x', 'http://moi:se cret@hote.test/']) {
      const out = door.loggedTarget(t)
      assert(!out.includes('passe') && !out.includes('secret') && !out.includes('cret'), `${t} → ${out}`)
    }
    equal(door.loggedTarget('https://medium.test/@auteur/article'), 'https://medium.test/@auteur/article', 'un « @ » du chemin reste')
  })

  await check('une cible trop longue est plafonnée', () => {
    door.logWebAccess({ kind: 'search', target: 'x'.repeat(5000), outcome: 'ok' })
    assert(door.readWebLog(1).entries[0].target.length <= 500, 'plafonnée')
  })

  await check('le filtre des refus et des échecs', () => {
    door.clearWebLog()
    door.logWebAccess({ kind: 'open', target: 'https://y.test/', outcome: 'ok' })
    door.logWebAccess({ kind: 'open', target: 'https://z.test/', outcome: 'blocked' })
    door.logWebAccess({ kind: 'open', target: 'https://z.test/', outcome: 'failed' })
    const r = door.readWebLog(50, true)
    assert(r.entries.length === 2 && r.entries.every((e) => e.outcome === 'blocked' || e.outcome === 'failed'), 'seulement les refus et échecs')
  })

  const lignes = (): string[] => fs.readFileSync(door.ACCESS_LOG_FILE, 'utf8').split('\n').filter((l) => l !== '')

  await check(`le journal se plafonne : au-delà de ${door.LOG_MAX} lignes, les ${door.LOG_KEEP} dernières et ${door.NET_KEEP} accès plus anciens restent`, () => {
    door.clearWebLog()
    for (let i = 0; i <= door.LOG_MAX; i++) door.logWebAccess({ kind: 'search', target: `n${i}`, outcome: 'ok' })
    const l = lignes()
    equal(l.length, door.LOG_KEEP + door.NET_KEEP, 'lignes gardées')
    equal(door.readWebLog(1).entries[0].target, `n${door.LOG_MAX}`, 'la plus récente est gardée')
    equal((JSON.parse(l[0]) as { target: string }).target, `n${door.LOG_MAX + 1 - door.LOG_KEEP - door.NET_KEEP}`, 'la plus ancienne gardée')
    door.clearWebLog()
    equal(door.readWebLog(10).total, 0, 'vidé')
  })

  await check('une avalanche de refus n’efface pas les accès qui ont touché le réseau', () => {
    door.clearWebLog()
    for (let i = 0; i < 100; i++) door.logWebAccess({ kind: 'open', target: `https://vrai.test/${i}`, outcome: 'ok' })
    for (let i = 0; i < door.LOG_MAX; i++) door.logWebAccess({ kind: 'open', target: 'https://refus.test/', outcome: 'blocked' })
    const l = lignes()
    equal(l.filter((x) => x.includes('vrai.test')).length, 100, 'les vrais accès sont gardés')
    assert(l.length <= door.LOG_KEEP + door.NET_KEEP, `plafonné : ${l.length}`)
    door.clearWebLog()
  })

  await check('le plafonnement passe même quand le fichier temporaire ne peut pas être écrit', () => {
    door.clearWebLog()
    fs.mkdirSync(door.ACCESS_LOG_FILE + '.tmp')
    try {
      for (let i = 0; i <= door.LOG_MAX; i++) door.logWebAccess({ kind: 'search', target: `t${i}`, outcome: 'ok' })
      equal(lignes().length, door.LOG_KEEP + door.NET_KEEP, 'plafonné sur place')
    } finally {
      fs.rmSync(door.ACCESS_LOG_FILE + '.tmp', { recursive: true, force: true })
      door.clearWebLog()
    }
  })

  console.log('\nL’API des Réglages')

  const app = express()
  app.use(express.json({ limit: '5mb' }))
  app.use(webRouter)
  const api = app.listen(0, '127.0.0.1')
  await new Promise<void>((r) => api.once('listening', () => r()))
  const apiBase = `http://127.0.0.1:${(api.address() as AddressInfo).port}`
  try {
    await check('lire, remplacer, relire la liste ; jamais un chemin absolu', async () => {
      const put = await fetch(apiBase + '/api/web/blocklist', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: 'a.test\n# un commentaire\nb.test\nmal écrit\n198.51.100.0/24\n' }),
      })
      equal(put.status, 200, 'statut du PUT')
      const v = (await put.json()) as { entries: number; invalid: { line: number }[]; file: string; text: string }
      equal(v.entries, 3, 'hôtes et plages compris')
      equal(v.invalid.length, 1, 'ligne non comprise')
      equal(v.file, 'web/blocked-hosts.txt', 'chemin relatif')
      const get = (await (await fetch(apiBase + '/api/web/blocklist')).json()) as { text: string; file: string }
      equal(get.text, 'a.test\n# un commentaire\nb.test\nmal écrit\n198.51.100.0/24\n', 'texte relu')
      assert(!JSON.stringify(get).includes(TMP.slice(0, 12)), 'aucun chemin absolu')
    })

    await check('un corps faux ou trop gros est refusé avec son code', async () => {
      const faux = await fetch(apiBase + '/api/web/blocklist', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: '{}' })
      equal(faux.status, 400, 'statut')
      equal(((await faux.json()) as { error: string }).error, 'webBlocklistExpected', 'code')
      const gros = await fetch(apiBase + '/api/web/blocklist', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: 'x'.repeat(door.BLOCKLIST_MAX_BYTES + 1) }),
      })
      equal(gros.status, 413, 'statut')
      equal(((await gros.json()) as { error: string }).error, 'webBlocklistTooLarge', 'code')
      assert(!door.isHostBlocked('nimporte-quoi.test'), 'la liste précédente reste en vigueur')
    })

    await check('lire le journal (filtré, limité) et le vider', async () => {
      door.logWebAccess({ kind: 'open', target: 'https://ok.test/', outcome: 'ok' })
      door.logWebAccess({ kind: 'open', target: 'https://non.test/', outcome: 'blocked' })
      const r = (await (await fetch(apiBase + '/api/web/log?limit=5&problems=1')).json()) as { entries: { outcome: string }[]; total: number }
      equal(r.total, 1, 'un seul refus')
      equal(r.entries[0].outcome, 'blocked', 'le refus')
      const del = await fetch(apiBase + '/api/web/log', { method: 'DELETE' })
      equal(del.status, 200, 'statut du DELETE')
      const vide = (await (await fetch(apiBase + '/api/web/log')).json()) as { total: number }
      equal(vide.total, 0, 'vidé')
    })
  } finally {
    api.close()
  }

  console.log('\nLes erreurs du serveur')

  await check('un chemin absolu entre guillemets disparaît en entier, espaces compris', () => {
    const msg = errors.scrubPaths("ENOENT: no such file or directory, open 'C:\\Users\\Prénom Nom\\hanami\\data\\x.json'")
    equal(msg, "ENOENT: no such file or directory, open '…/x.json'", 'message')
    const sansGuillemets = errors.scrubPaths('mkdir C:\\a\\b\\c.txt a échoué ; /home/moi/hanami/d.json aussi')
    assert(!sansGuillemets.includes('C:') && !sansGuillemets.includes('/home'), sansGuillemets)
    equal(errors.scrubPaths('backend http://127.0.0.1:8080/v1/chat injoignable'), 'backend http://127.0.0.1:8080/v1/chat injoignable', 'une URL reste')
  })

  const errApp = express()
  errApp.use(express.json())
  errApp.post('/api/essai', (_req, res) => void res.json({ ok: true }))
  errApp.get('/api/boum', () => {
    throw new Error("boum dans 'C:\\Users\\Prénom Nom\\x.json'")
  })
  errApp.use('/api', errors.apiErrorHandler)
  errApp.get('/page-boum', () => {
    throw new Error('boum')
  })
  errApp.get('/page-400', () => {
    throw Object.assign(new Error('mauvaise demande'), { status: 400 })
  })
  errApp.use(errors.lastErrorHandler)
  const errSrv = errApp.listen(0, '127.0.0.1')
  await new Promise<void>((r) => errSrv.once('listening', () => r()))
  const errBase = `http://127.0.0.1:${(errSrv.address() as AddressInfo).port}`
  const erreur = console.error
  const journal: string[] = []
  console.error = (...a: unknown[]) => void journal.push(a.map((x) => (x instanceof Error ? x.message : String(x))).join(' '))
  try {
    await check('une erreur de /api répond TOUJOURS en JSON codé, sans pile ni chemin (encodage, JSON, imprévue)', async () => {
      const latin = await fetch(errBase + '/api/essai', { method: 'POST', headers: { 'Content-Type': 'application/json; charset=latin1' }, body: '{}' })
      equal(latin.status, 415, 'statut (encodage non pris en charge)')
      const corps = await latin.text()
      equal(corps, JSON.stringify({ error: 'badRequest', params: { status: 415 } }), 'corps')
      const casse = await fetch(errBase + '/api/essai', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{' })
      equal(((await casse.json()) as { error: string }).error, 'badJson', 'JSON invalide')
      const boum = await fetch(errBase + '/api/boum')
      equal(boum.status, 500, 'statut (imprévue)')
      equal(await boum.text(), JSON.stringify({ error: 'internalError' }), 'ni message ni chemin')
      assert(journal.some((j) => j.includes('boum')), 'la console garde le détail')
    })

    await check('hors /api, une erreur répond un texte court, jamais la page d’Express', async () => {
      const boum = await fetch(errBase + '/page-boum')
      equal(boum.status, 500, 'statut')
      equal(await boum.text(), 'Internal error', 'texte')
      const mauvaise = await fetch(errBase + '/page-400')
      equal(mauvaise.status, 400, 'statut')
      equal(await mauvaise.text(), 'Bad request', 'texte')
    })
  } finally {
    console.error = erreur
    errSrv.close()
  }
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
    process.exit(failures.length ? 1 : 0)
  })
