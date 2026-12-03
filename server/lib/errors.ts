// Envoi des erreurs HTTP — le contrat codes/phrases (shared/errorCodes.ts) :
// le serveur envoie un CODE (+ paramètres), jamais une phrase ; les phrases
// existent dans les deux langues côté client (i18n.ts).
import type { NextFunction, Request, Response } from 'express'
import { CodedError, ErrorCodes, type ErrorCode, type ErrorParams } from '../../shared/errorCodes'

/** Réponse d'erreur CODÉE : le client choisit la phrase dans SA langue. */
export function httpError(res: Response, status: number, code: ErrorCode, params?: ErrorParams): void {
  res.status(status).json(params ? { error: code, params } : { error: code })
}

/**
 * Envoie une erreur au client.
 * - CodedError → le code (+ params) part tel quel, la phrase est traduite côté client.
 * - Sinon → le message brut, comme avant (erreur interne imprévue, message
 *   technique d'une dépendance) : l'affichage reste lisible, jamais vide.
 */
export function sendJsonError(res: Response, status: number, e: unknown): void {
  if (e instanceof CodedError) {
    httpError(res, status, e.code, e.params)
    return
  }
  res.status(status).json({ error: scrubPaths(e instanceof Error ? e.message : String(e)) })
}

function shortPath(p: string): string {
  const tail = p.split(/[\\/]/).filter(Boolean).pop() ?? ''
  return `…${tail ? '/' + tail : ''}`
}

/**
 * Retire les chemins ABSOLUS d'un message d'erreur brut. Une erreur système
 * (« ENOENT … mkdir 'C:\Users\…' ») part telle quelle au client — et le
 * serveur peut être joignable depuis Internet (tunnel) : le chemin du dossier
 * de données, nom d'utilisateur Windows compris, n'a rien à y faire. Le nom du
 * fichier final reste, c'est lui qui aide à comprendre ; la console du serveur,
 * elle, garde le message complet.
 */
export function scrubPaths(message: string): string {
  // Un chemin entre guillemets (ce que citent les erreurs système) peut contenir
  // des espaces (« C:\Users\Prénom Nom\… ») : il est remplacé EN ENTIER.
  const quoted = message.replace(/(['"])((?:[A-Za-z]:[\\/]|\\\\|\/)[^'"\r\n]*)\1/g, (_m, q: string, p: string) => `${q}${shortPath(p)}${q}`)
  // Le début du chemin ne doit pas coller à une lettre, un « : » ni un « / » :
  // « http://… » (le « p: » d'un schéma) et le milieu d'une URL sont épargnés —
  // une URL de backend dans un message aide l'utilisateur, elle ne trahit rien.
  return quoted.replace(/(?<![\w:/.])(?:[A-Za-z]:[\\/]|\\\\|\/(?=[^\s'"]*\/))[^\s'"]*/g, shortPath)
}

function statusOf(err: unknown): number | null {
  const e = err as { status?: unknown; statusCode?: unknown } | null
  const status = Number(e?.status ?? e?.statusCode)
  return Number.isInteger(status) && status >= 400 && status < 600 ? status : null
}

/**
 * Le filet d'erreurs de /api : TOUT y répond en JSON codé, même une erreur
 * imprévue. La page d'erreur d'Express montrerait sa pile — des chemins absolus —
 * et ce filet sert aussi les requêtes qui n'ont pas encore passé l'authentification
 * (le corps est lu avant elle : un encodage non pris en charge échoue là).
 */
export function apiErrorHandler(err: unknown, _req: Request, res: Response, next: NextFunction): void {
  if (res.headersSent) {
    next(err) // réponse déjà partie : Express ferme la connexion, sans page
    return
  }
  const type = (err as { type?: unknown } | null)?.type
  const status = statusOf(err)
  if (type === 'entity.parse.failed') httpError(res, 400, ErrorCodes.badJson)
  else if (type === 'entity.too.large') httpError(res, 413, ErrorCodes.bodyTooLarge)
  else if (status !== null && status < 500) httpError(res, status, ErrorCodes.badRequest, { status })
  else {
    // Ni la pile ni le message au client : la console du serveur les garde.
    console.error('[api] erreur imprévue :', err)
    httpError(res, 500, ErrorCodes.internalError)
  }
}

/** Le dernier filet, hors /api (statiques, page) : un texte court, jamais la page d'erreur d'Express. */
export function lastErrorHandler(err: unknown, _req: Request, res: Response, next: NextFunction): void {
  if (res.headersSent) {
    next(err)
    return
  }
  const status = statusOf(err) ?? 500
  if (status >= 500) console.error('[hanami] erreur imprévue :', err)
  res.status(status).type('text/plain').send(status < 500 ? 'Bad request' : 'Internal error')
}
