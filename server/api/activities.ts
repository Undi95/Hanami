// Les activités — le menu « Activités » (server/lib/activities.ts) :
//   GET    /api/activities                      la liste (avec ce qui manque, et les autorisations « solo »)
//   GET    /api/activities/:id                  une activité, règles comprises
//   POST   /api/activities                      créer la sienne
//   PUT    /api/activities/:id                  modifier la sienne
//   DELETE /api/activities/:id                  retirer la sienne (mise de côté, jamais effacée)
//   PUT    /api/activities/:id/solo             { allowed } : le personnage autonome peut-il la lancer seul ?
//   GET    /api/characters/:id/activity         l'activité en cours de ce personnage
//   POST   /api/characters/:id/activity         { activityId, chatId } : la lancer à deux
//   DELETE /api/characters/:id/activity         la terminer
//   POST   /api/characters/:id/activity/move    { direction } : le coup de l'utilisateur (Fusion à deux),
//                                               puis celui du personnage, en arrière-plan
import { Router, type Response } from 'express'
import { loadSettings } from '../config'
import {
  createActivity,
  currentActivity,
  getActivity,
  listActivities,
  normalizeActivityInput,
  playFusion,
  removeActivity,
  setSoloAllowed,
  startActivity,
  stopActivity,
  updateActivity,
} from '../lib/activities'
import { isPlaying, playModelMove } from '../lib/activityTurn'
import { DIRECTIONS, type Direction } from '../lib/fusion'
import { getCharacter, readChat } from '../lib/storage'
import { yieldToUser } from '../lib/turnGate'
import { httpError, sendJsonError } from '../lib/errors'
import { CodedError, ErrorCodes, type ErrorCode } from '../../shared/errorCodes'

export const activitiesRouter = Router()

const STATUS: Partial<Record<ErrorCode, number>> = {
  [ErrorCodes.activityNotFound]: 404,
  [ErrorCodes.activityBuiltin]: 403,
  [ErrorCodes.activityModeInvalid]: 400,
  [ErrorCodes.activityNotAllowed]: 403,
  [ErrorCodes.activityBusy]: 409,
  [ErrorCodes.activityMissingTools]: 409,
  [ErrorCodes.activityNone]: 404,
  [ErrorCodes.activityNotYourTurn]: 409,
  [ErrorCodes.activityInvalid]: 400,
  [ErrorCodes.activityMoveBlocked]: 400,
  [ErrorCodes.characterNotFound]: 404,
  [ErrorCodes.chatNotFound]: 404,
}

function fail(res: Response, e: unknown): void {
  if (e instanceof CodedError) sendJsonError(res, STATUS[e.code] ?? 500, e)
  else sendJsonError(res, 500, e)
}

// ── Le catalogue ────────────────────────────────────────────────────────────

activitiesRouter.get('/api/activities', (_req, res) => {
  try {
    res.json({ activities: listActivities(loadSettings()) })
  } catch (e) {
    fail(res, e)
  }
})

activitiesRouter.get('/api/activities/:id', (req, res) => {
  try {
    const a = getActivity(req.params.id, loadSettings())
    if (!a) {
      httpError(res, 404, ErrorCodes.activityNotFound, { id: req.params.id })
      return
    }
    res.json(a)
  } catch (e) {
    fail(res, e)
  }
})

activitiesRouter.post('/api/activities', (req, res) => {
  try {
    const input = normalizeActivityInput(req.body)
    if (!input) {
      httpError(res, 400, ErrorCodes.activityInvalid)
      return
    }
    const id = createActivity(input)
    res.status(201).json(getActivity(id, loadSettings()))
  } catch (e) {
    fail(res, e)
  }
})

activitiesRouter.put('/api/activities/:id', (req, res) => {
  try {
    const input = normalizeActivityInput(req.body)
    if (!input) {
      httpError(res, 400, ErrorCodes.activityInvalid)
      return
    }
    updateActivity(req.params.id, input)
    res.json(getActivity(req.params.id, loadSettings()))
  } catch (e) {
    fail(res, e)
  }
})

activitiesRouter.delete('/api/activities/:id', (req, res) => {
  try {
    removeActivity(req.params.id)
    res.json({ ok: true })
  } catch (e) {
    fail(res, e)
  }
})

activitiesRouter.put('/api/activities/:id/solo', (req, res) => {
  try {
    const allowed = (req.body as { allowed?: unknown } | undefined)?.allowed
    if (typeof allowed !== 'boolean') {
      httpError(res, 400, ErrorCodes.badRequest, { status: 400 })
      return
    }
    setSoloAllowed(req.params.id, allowed)
    res.json(getActivity(req.params.id, loadSettings()))
  } catch (e) {
    fail(res, e)
  }
})

// ── L'activité en cours d'un personnage ────────────────────────────────────

function needCharacter(res: Response, id: string): boolean {
  if (getCharacter(id)) return true
  httpError(res, 404, ErrorCodes.characterNotFound, { id })
  return false
}

activitiesRouter.get('/api/characters/:id/activity', (req, res) => {
  try {
    if (!needCharacter(res, req.params.id)) return
    res.set('Cache-Control', 'no-store')
    res.json({ current: currentActivity(req.params.id), playing: isPlaying(req.params.id) })
  } catch (e) {
    fail(res, e)
  }
})

activitiesRouter.post('/api/characters/:id/activity', async (req, res) => {
  try {
    const id = req.params.id
    if (!needCharacter(res, id)) return
    const body = (req.body ?? {}) as { activityId?: unknown; chatId?: unknown }
    if (typeof body.activityId !== 'string' || typeof body.chatId !== 'string' || !body.chatId) {
      httpError(res, 400, ErrorCodes.badRequest, { status: 400 })
      return
    }
    try {
      readChat(id, body.chatId)
    } catch {
      httpError(res, 404, ErrorCodes.chatNotFound, { id: body.chatId })
      return
    }
    // L'utilisateur a toujours le dernier mot : un tour autonome en cours lui rend la main.
    await yieldToUser()
    res.json(startActivity(id, body.activityId, 'duo', 'user', loadSettings(), { chatId: body.chatId }))
  } catch (e) {
    fail(res, e)
  }
})

activitiesRouter.delete('/api/characters/:id/activity', async (req, res) => {
  try {
    if (!needCharacter(res, req.params.id)) return
    await yieldToUser()
    stopActivity(req.params.id)
    res.json({ ok: true })
  } catch (e) {
    fail(res, e)
  }
})

activitiesRouter.post('/api/characters/:id/activity/move', (req, res) => {
  try {
    const id = req.params.id
    if (!needCharacter(res, id)) return
    const direction = (req.body as { direction?: unknown } | undefined)?.direction
    if (typeof direction !== 'string' || !(DIRECTIONS as readonly string[]).includes(direction)) {
      httpError(res, 400, ErrorCodes.badRequest, { status: 400 })
      return
    }
    const cur = currentActivity(id)
    if (!cur?.fusion || cur.mode !== 'duo') {
      httpError(res, 404, ErrorCodes.activityNone)
      return
    }
    const r = playFusion(id, 'user', direction as Direction)
    if (r.kind === 'blocked') {
      httpError(res, 400, ErrorCodes.activityMoveBlocked)
      return
    }
    const theirTurn = r.view.turn === 'model' && !r.view.over
    res.json({ current: currentActivity(id), playing: theirTurn })
    // Puis le coup du personnage, en arrière-plan : le plateau suit par GET.
    if (theirTurn) void playModelMove(id).catch((e) => console.warn('[activities]', e instanceof Error ? e.message : String(e)))
  } catch (e) {
    fail(res, e)
  }
})
