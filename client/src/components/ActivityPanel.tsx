// Le plateau d'une activité qui a un visuel (le jeu Fusion), à côté de la
// conversation. À deux : vos coups (les flèches du clavier sur le plateau, ou
// les boutons), puis celui du personnage ; en solo : ce qu'il fait, à regarder
// ou à masquer. Le plateau suit le serveur tant qu'une activité est en cours
// (interrogation légère, plus lente quand rien ne se passe).
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import * as api from '../api'
import { useI18n } from '../i18n'
import type { CharacterMeta, CurrentActivity } from '../../../shared/types'

const FAST_MS = 1500
const SLOW_MS = 6000
type Direction = 'up' | 'down' | 'left' | 'right'
const KEYS: Record<string, Direction> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' }

interface Props {
  character: CharacterMeta | null
  /** Change quand l'activité a été lancée ou terminée ailleurs (le menu) : relire tout de suite. */
  signal: number
  /** Le personnage vient de jouer : ses mots ont pu arriver dans la conversation. */
  onTheirMove: () => void
}

export default function ActivityPanel({ character, signal, onTheirMove }: Props) {
  const { t } = useI18n()
  const [cur, setCur] = useState<CurrentActivity | null>(null)
  const [playing, setPlaying] = useState(false)
  const [hidden, setHidden] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const seenMoves = useRef(-1)
  const onTheirMoveRef = useRef(onTheirMove)
  onTheirMoveRef.current = onTheirMove
  const characterId = character?.id ?? null

  useEffect(() => {
    setCur(null)
    seenMoves.current = -1
    if (!characterId) return
    let alive = true
    let timer: number | undefined
    const load = async (): Promise<void> => {
      try {
        if (!document.hidden) {
          const r = await api.getCurrentActivity(characterId)
          if (!alive) return
          setCur(r.current)
          setPlaying(r.playing)
          const moves = r.current?.fusion?.moves ?? -1
          if (seenMoves.current >= 0 && moves > seenMoves.current && r.current?.fusion?.last?.by === 'model') onTheirMoveRef.current()
          seenMoves.current = moves
          if (!alive) return
          timer = window.setTimeout(() => void load(), r.current ? FAST_MS : SLOW_MS)
          return
        }
      } catch {
        // serveur injoignable : on réessaie plus tard
      }
      if (alive) timer = window.setTimeout(() => void load(), SLOW_MS)
    }
    void load()
    return () => {
      alive = false
      if (timer !== undefined) window.clearTimeout(timer)
    }
  }, [characterId, signal])

  const fusion = cur?.fusion
  if (!character || !cur || !fusion) return null

  const duo = cur.mode === 'duo'
  const myTurn = duo && fusion.turn === 'user' && !fusion.over && !playing
  const name = character.name

  const play = (direction: Direction): void => {
    if (!myTurn || busy) return
    setBusy(true)
    setError('')
    api
      .activityMove(character.id, direction)
      .then((r) => {
        setCur(r.current)
        setPlaying(r.playing)
        seenMoves.current = r.current?.fusion?.moves ?? seenMoves.current
      })
      .catch((e) => setError(api.errorMessage(e)))
      .finally(() => setBusy(false))
  }

  const close = (): void => {
    api
      .stopActivity(character.id)
      .then(() => setCur(null))
      .catch((e) => setError(api.errorMessage(e)))
  }

  if (hidden) {
    return (
      <button type="button" className="activity-reopen" onClick={() => setHidden(false)}>
        {t('fusionShow')} · {t('fusionScore', { n: fusion.score })}
      </button>
    )
  }

  const status = fusion.over
    ? t('fusionOver', { n: fusion.score })
    : !duo
      ? t('fusionSolo', { name })
      : myTurn
        ? t('fusionYourTurn')
        : t('fusionTheirTurn', { name })

  const onKey = (e: KeyboardEvent<HTMLDivElement>): void => {
    const d = KEYS[e.key]
    if (!d) return
    e.preventDefault()
    play(d)
  }

  return (
    <section className="activity-panel" aria-label={t('activityFusionName')}>
      <header className="activity-panel-head">
        <strong>{t('activityFusionName')}</strong>
        <span className="hint">
          {t('fusionScore', { n: fusion.score })} · {t('fusionBest', { n: fusion.best })} · {t('fusionMoves', { n: fusion.moves })}
        </span>
        <button className="btn small" type="button" onClick={() => setHidden(true)}>
          {t('fusionHide')}
        </button>
      </header>
      <div
        className={`fusion-board${myTurn ? ' my-turn' : ''}`}
        tabIndex={duo ? 0 : -1}
        role="grid"
        aria-label={status}
        onKeyDown={onKey}
        onClick={(e) => (e.currentTarget as HTMLDivElement).focus()}
      >
        {fusion.cells.map((v, i) => (
          <div key={i} role="gridcell" className={`fusion-tile${v ? ` v${Math.min(v, 2048)}` : ''}`}>
            {v || ''}
          </div>
        ))}
      </div>
      <p className="fusion-status">{status}</p>
      {fusion.last?.auto && <p className="hint">{t('fusionLastAuto')}</p>}
      {duo && !fusion.over && (
        <div className="fusion-pad">
          <button className="btn small" type="button" disabled={!myTurn || busy} onClick={() => play('left')} aria-label={t('fusionLeft')}>
            ←
          </button>
          <button className="btn small" type="button" disabled={!myTurn || busy} onClick={() => play('up')} aria-label={t('fusionUp')}>
            ↑
          </button>
          <button className="btn small" type="button" disabled={!myTurn || busy} onClick={() => play('down')} aria-label={t('fusionDown')}>
            ↓
          </button>
          <button className="btn small" type="button" disabled={!myTurn || busy} onClick={() => play('right')} aria-label={t('fusionRight')}>
            →
          </button>
        </div>
      )}
      {duo && <p className="hint">{t('fusionKeysHint')}</p>}
      <div className="activity-panel-foot">
        <button className="btn small" type="button" onClick={close}>
          {t('fusionClose')}
        </button>
      </div>
      {error && <p className="msg-err">{error}</p>}
    </section>
  )
}
