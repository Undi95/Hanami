// Boot du serveur Hanami : Express + API + statiques + Vite middleware (dev) / dist (prod).
import express from 'express'
import os from 'node:os'
import path from 'node:path'
import { IS_PROD, PORT } from './config'
import {
  BACKGROUNDS_DIR,
  DATA_DIR,
  ENVIRONMENTS_DIR,
  PORTRAITS_DIR,
  ROOT,
  VRMA_DIR,
  VRM_DIR,
  ensureDataDirs,
} from './lib/storage'
import { authMiddleware, loginRouter } from './lib/auth'
import { apiErrorHandler, httpError, lastErrorHandler } from './lib/errors'
import { gzipStatic } from './lib/gzipStatic'
import { ErrorCodes } from '../shared/errorCodes'
import { settingsRouter } from './api/settings'
import { chatRouter } from './api/chat'
import { charactersRouter } from './api/characters'
import { memoryRouter } from './api/memory'
import { importRouter } from './api/importer'
import { assetsRouter } from './api/assets'
import { creditsRouter } from './api/credits'
import { ttsRouter } from './api/tts'
import { statsRouter } from './api/stats'
import { backupRouter } from './api/backup'
import { defaultRoots } from './lib/backupArchive'
import { purgeStaging } from './lib/backupRestore'
import { startSpontaneous } from './lib/spontaneous'
import { startAutonomous } from './lib/autonomous'
import { startEnvironmentIndex } from './lib/envIndex'
import { uiRouter } from './api/ui'
import { webRouter } from './api/web'
import { autonomyRouter } from './api/autonomy'
import { activitiesRouter } from './api/activities'

function firstLanIPv4(): string {
  for (const list of Object.values(os.networkInterfaces())) {
    for (const net of list ?? []) {
      if (net.family === 'IPv4' && !net.internal) return net.address
    }
  }
  return ''
}

async function main(): Promise<void> {
  ensureDataDirs()
  // Archives déposées pour un aperçu de restauration puis oubliées (onglet fermé,
  // coupure) : elles contiennent config.json, donc la clé API et le mot de passe.
  // Elles ne survivent pas à un redémarrage.
  purgeStaging(defaultRoots(), 0)
  const app = express()
  // En production, Express ne montre jamais sa pile (le dernier filet plus bas
  // répond de toute façon avant lui) : ceinture et bretelles.
  if (IS_PROD) app.set('env', 'production')

  // Garde CSRF : refus des requêtes mutantes cross-site. Les requêtes
  // same-origin du client et les outils sans header Origin (curl) passent.
  app.use((req, res, next) => {
    if (req.method === 'POST' || req.method === 'PUT' || req.method === 'DELETE') {
      if (req.headers['sec-fetch-site'] === 'cross-site') {
        httpError(res, 403, ErrorCodes.corsBlocked)
        return
      }
      const origin = req.headers.origin
      if (origin) {
        let originHost = ''
        try {
          originHost = new URL(origin).host
        } catch {
          /* Origin malformé (ex. "null") → refus */
        }
        if (!originHost || originHost !== req.headers.host) {
          httpError(res, 403, ErrorCodes.badOrigin)
          return
        }
      }
    }
    next()
  })

  app.use(express.json({ limit: '5mb' }))

  // Auth : tout /api/* est gardé SAUF /api/login (enregistré avant le middleware).
  app.use(loginRouter)
  app.use('/api', authMiddleware)

  // API — routeurs à chemins complets /api/... .
  app.use(settingsRouter)
  app.use(chatRouter)
  app.use(charactersRouter)
  app.use(memoryRouter)
  app.use(importRouter)
  app.use(assetsRouter)
  app.use(creditsRouter)
  app.use(ttsRouter)
  app.use(statsRouter)
  app.use(uiRouter)
  app.use(webRouter)
  app.use(autonomyRouter)
  app.use(activitiesRouter)
  app.use(backupRouter)

  // Filet de l'API : TOUT ce qui reste sous /api répond en JSON codé, comme le
  // reste du contrat — Express renvoyait sa page HTML par défaut (« Cannot GET »,
  // « SyntaxError » de body-parser), que le client ne sait pas lire.
  app.use('/api', (req, res) => httpError(res, 404, ErrorCodes.apiNotFound, { path: req.path }))
  app.use('/api', apiErrorHandler)

  // Statiques (non gardés).
  // Les gros binaires 3D passent d'abord par gzipStatic (compressés une fois,
  // −26 à −58 %) ; Range, client sans gzip et le reste retombent sur le statique.
  app.use('/vrm', gzipStatic(VRM_DIR))
  app.use('/vrm', express.static(VRM_DIR))
  app.use('/backgrounds', express.static(BACKGROUNDS_DIR))
  // Portraits 2D des personnages sans modèle VRM (images des cards importées).
  app.use('/portraits', express.static(PORTRAITS_DIR))
  // Décors 3D (.glb + sidecar .json de placement) et animations (.vrma) : gros
  // fichiers, servis par express.static pour bénéficier de l'ETag et du Range.
  app.use('/environments', gzipStatic(ENVIRONMENTS_DIR))
  app.use('/environments', express.static(ENVIRONMENTS_DIR))
  app.use('/vrma', gzipStatic(VRMA_DIR))
  app.use('/vrma', express.static(VRMA_DIR))

  if (IS_PROD) {
    const dist = path.join(ROOT, 'dist')
    app.use(express.static(dist))
    // Fallback SPA : tout sauf /api renvoie index.html.
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api')) {
        next()
        return
      }
      res.sendFile(path.join(dist, 'index.html'))
    })
  } else {
    // Vite en middleware — EN DERNIER (après API et statiques).
    const { createServer } = await import('vite')
    const vite = await createServer({
      // configFile explicite : avec seulement root=client/, Vite chercherait
      // vite.config.ts DANS client/ et ne le trouverait pas → pas de plugin
      // React ni d'optimizeDeps → double copie de React (« Invalid hook call »).
      configFile: path.join(ROOT, 'vite.config.ts'),
      root: path.join(ROOT, 'client'),
      server: { middlewareMode: true },
      appType: 'spa',
    })
    // Défense en profondeur : /@fs/ (Vite) sert des fichiers arbitraires du
    // disque — on interdit tout chemin qui tombe sous data/ (config, chats,
    // mémoire), en plus du server.fs.deny de vite.config.ts. On décode la
    // pathname (%5C, %2E…) et on normalise les séparateurs Windows.
    app.use((req, res, next) => {
      const [rawPath] = req.url.split('?')
      let pathname = rawPath
      try {
        pathname = decodeURIComponent(rawPath)
      } catch {
        /* séquence % malformée → version brute */
      }
      pathname = pathname.replace(/\\/g, '/')
      if (pathname.startsWith('/@fs/')) {
        const target = path.resolve(pathname.slice('/@fs/'.length))
        const rel = path.relative(DATA_DIR, target)
        if (rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))) {
          httpError(res, 403, ErrorCodes.accessDenied)
          return
        }
      }
      next()
    })
    app.use(vite.middlewares)
  }

  // Dernier filet, hors /api : jamais la page d'erreur d'Express (sa pile cite
  // des chemins absolus, et le serveur peut être joignable depuis Internet).
  app.use(lastErrorHandler)

  // Dev : écoute locale par défaut (l'outillage Vite comme /@fs/ ne doit pas
  // être exposé au LAN) ; HOST=0.0.0.0 pour l'ouvrir explicitement. Prod : LAN.
  const host = process.env.HOST || (IS_PROD ? '0.0.0.0' : '127.0.0.1')
  app.listen(PORT, host, () => {
    console.log(`Hanami démarré (${IS_PROD ? 'prod' : 'dev'})`)
    console.log(`  local  : http://127.0.0.1:${PORT}`)
    const lan = firstLanIPv4()
    if (host === '0.0.0.0' && lan) {
      console.log(`  réseau : http://${lan}:${PORT} (accès mobile)`)
    } else if (!IS_PROD) {
      console.log(`  réseau : non exposé — HOST=0.0.0.0 npm run dev pour le LAN, ou npm start`)
    }
  })

  // Messages spontanés : le personnage peut écrire de lui-même (opt-in, Réglages).
  startSpontaneous()
  // Tours autonomes : le personnage a des tours à lui, sur un minuteur (opt-in, Réglages).
  startAutonomous()

  // Décors 3D : analyse des .glb qui n'en ont pas (ou plus) une à jour. En tâche
  // de fond, une pièce à la fois, en rendant la main à la boucle d'événements —
  // le serveur répond normalement pendant ce temps, et un décor non analysé
  // reste utilisable comme fond.
  startEnvironmentIndex()
}

main().catch((e) => {
  console.error('[hanami] échec du démarrage :', e)
  process.exit(1)
})
