// Le côté autonome — GET/PUT /api/autonomy. Hanami a deux usages : le côté
// SIMPLE (on parle, le personnage répond) et le côté AUTONOME, où vit UN
// personnage au plus : il a ses tours à lui (lib/autonomous.ts), dans sa
// dernière conversation, même quand l'utilisateur parle à un autre.
//
// Ces réglages ne changent que par ici (la fiche du personnage), jamais par le
// PUT des Réglages : une fenêtre de Réglages restée ouverte ne doit pas défaire
// un changement fait depuis la fiche.
import { Router } from 'express'
import { AUTONOMOUS_PACE_MAX, AUTONOMOUS_PACE_MIN, saveSettings } from '../config'
import { adoptLegacyAutonomy } from '../lib/autonomous'
import { getCharacter } from '../lib/storage'
import { yieldToUser } from '../lib/turnGate'
import { httpError, sendJsonError } from '../lib/errors'
import { ErrorCodes } from '../../shared/errorCodes'
import type { AutonomyState, Settings } from '../../shared/types'

export const autonomyRouter = Router()

/** L'état du côté autonome. Un personnage autonome disparu (supprimé à la main) compte pour personne. */
export function autonomyState(settings: Settings = adoptLegacyAutonomy()): AutonomyState {
  const id = settings.autonomousCharacter
  const characterId = id !== '' && getCharacter(id) ? id : ''
  return { characterId, enabled: characterId !== '' && settings.autonomousEnabled, paceSeconds: settings.autonomousPaceSeconds }
}

autonomyRouter.get('/api/autonomy', (_req, res) => {
  try {
    res.set('Cache-Control', 'no-store')
    res.json(autonomyState())
  } catch (e) {
    sendJsonError(res, 500, e)
  }
})

/**
 * PUT { characterId?, enabled?, paceSeconds?, replace? }
 *  - characterId : un id envoie ce personnage du côté autonome, ses tours en
 *    marche ; '' ramène le personnage autonome du côté simple, ses tours
 *    s'arrêtent. Si un AUTRE y vit déjà : 409 autonomousTaken { name }, sauf
 *    avec replace: true, qui ramène l'autre du côté simple.
 *  - enabled : ses tours en marche ou en pause (il faut un personnage autonome).
 *  - paceSeconds : le rythme, un entier dans les bornes du minuteur.
 * Rend l'état après changement.
 */
autonomyRouter.put('/api/autonomy', async (req, res) => {
  try {
    const body = (req.body ?? {}) as Record<string, unknown>
    const current = autonomyState()
    const patch: Partial<Settings> = {}
    let next = current.characterId
    if (body.characterId !== undefined) {
      if (typeof body.characterId !== 'string') {
        httpError(res, 400, ErrorCodes.badRequest, { status: 400 })
        return
      }
      const id = body.characterId.trim()
      if (id !== '' && !getCharacter(id)) {
        httpError(res, 404, ErrorCodes.characterNotFound, { id })
        return
      }
      if (id !== '' && current.characterId !== '' && current.characterId !== id && body.replace !== true) {
        httpError(res, 409, ErrorCodes.autonomousTaken, { name: getCharacter(current.characterId)?.name ?? current.characterId })
        return
      }
      next = id
      patch.autonomousCharacter = id
      // Changer de côté démarre ses tours ; revenir du côté simple les arrête.
      if (id !== current.characterId) patch.autonomousEnabled = id !== ''
    }
    if (body.enabled !== undefined) {
      if (typeof body.enabled !== 'boolean') {
        httpError(res, 400, ErrorCodes.badRequest, { status: 400 })
        return
      }
      if (body.enabled && next === '') {
        httpError(res, 400, ErrorCodes.autonomousNoCharacter)
        return
      }
      patch.autonomousEnabled = body.enabled
    }
    if (body.paceSeconds !== undefined) {
      const pace = body.paceSeconds
      if (typeof pace !== 'number' || !Number.isInteger(pace) || pace < AUTONOMOUS_PACE_MIN || pace > AUTONOMOUS_PACE_MAX) {
        httpError(res, 400, ErrorCodes.autonomousPaceInvalid, { min: AUTONOMOUS_PACE_MIN, max: AUTONOMOUS_PACE_MAX })
        return
      }
      patch.autonomousPaceSeconds = pace
    }
    // Un tour en cours ne doit rien écrire après qu'on a changé de personnage
    // autonome ou mis ses tours en pause : il est abandonné, et noté, d'abord.
    if ((patch.autonomousCharacter !== undefined && patch.autonomousCharacter !== current.characterId) || patch.autonomousEnabled === false) {
      await yieldToUser()
    }
    res.json(autonomyState(saveSettings(patch)))
  } catch (e) {
    sendJsonError(res, 500, e)
  }
})
