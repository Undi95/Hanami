// La porte vers Internet, côté Réglages (server/lib/webDoor.ts) :
//   GET    /api/web/blocklist          → la liste des hôtes bloqués telle qu'elle est comprise
//   PUT    /api/web/blocklist {text}   → la remplace (texte gardé tel quel, commentaires compris)
//   GET    /api/web/log?limit=&problems=1 → les dernières lignes du journal des accès
//   DELETE /api/web/log                → vide le journal
// Derrière l'authMiddleware global de /api (server/index.ts), comme toutes les routes.
import { Router } from 'express'
import { httpError, sendJsonError } from '../lib/errors'
import { ErrorCodes } from '../../shared/errorCodes'
import { BLOCKLIST_MAX_BYTES, blocklistView, clearWebLog, readWebLog, writeBlocklistText } from '../lib/webDoor'

export const webRouter = Router()

webRouter.get('/api/web/blocklist', (_req, res) => {
  res.set('Cache-Control', 'no-store')
  res.json(blocklistView())
})

webRouter.put('/api/web/blocklist', (req, res) => {
  const body = req.body as { text?: unknown } | undefined
  if (!body || typeof body !== 'object' || typeof body.text !== 'string') {
    httpError(res, 400, ErrorCodes.webBlocklistExpected)
    return
  }
  if (Buffer.byteLength(body.text, 'utf8') > BLOCKLIST_MAX_BYTES) {
    httpError(res, 413, ErrorCodes.webBlocklistTooLarge, { maxKo: BLOCKLIST_MAX_BYTES / 1024 })
    return
  }
  try {
    writeBlocklistText(body.text)
  } catch (e) {
    sendJsonError(res, 500, e)
    return
  }
  res.set('Cache-Control', 'no-store')
  res.json(blocklistView())
})

webRouter.get('/api/web/log', (req, res) => {
  const limit = Number(req.query.limit)
  const problems = req.query.problems === '1' || req.query.problems === 'true'
  res.set('Cache-Control', 'no-store')
  res.json(readWebLog(Number.isFinite(limit) ? limit : 200, problems))
})

webRouter.delete('/api/web/log', (_req, res) => {
  try {
    clearWebLog()
  } catch (e) {
    sendJsonError(res, 500, e)
    return
  }
  res.json({ ok: true })
})
