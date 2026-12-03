// La porte vers Internet, dans les Réglages (section Recherche web) : ce que les
// outils web laissent sortir et entrer, sous le contrôle de l'utilisateur.
//   - la liste des hôtes bloqués, enregistrée À PART du formulaire des Réglages
//     (c'est un fichier, data/web/blocked-hosts.txt, pas un réglage) ;
//   - le journal des accès : chaque recherche et chaque page demandées par un
//     personnage, servies ou refusées.
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import * as api from '../api'
import { useI18n, type Key } from '../i18n'
import type { WebAccessEntry, WebAccessOutcome, WebBlocklistView } from '../../../shared/types'
import Dialog from './Dialog'
import Toggle from './Toggle'

const LOG_SHOWN = 300
const LOG_KEEP = 5000 // server/lib/webDoor.ts

const OUTCOME_KEY: Record<WebAccessOutcome, Key> = {
  ok: 'webLogOutcomeOk',
  empty: 'webLogOutcomeEmpty',
  blocked: 'webLogOutcomeBlocked',
  refused: 'webLogOutcomeRefused',
  failed: 'webLogOutcomeFailed',
}

export default function WebDoorPanel() {
  const { t } = useI18n()
  const [view, setView] = useState<WebBlocklistView | null>(null)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')
  const [logOpen, setLogOpen] = useState(false)

  useEffect(() => {
    let alive = true
    api
      .getWebBlocklist()
      .then((v) => {
        if (!alive) return
        setView(v)
        setText(v.text)
      })
      .catch((e) => alive && setError(api.errorMessage(e)))
    return () => {
      alive = false
    }
  }, [])

  const dirty = view !== null && text !== view.text

  const save = async () => {
    setBusy(true)
    setError('')
    setSaved(false)
    try {
      const v = await api.putWebBlocklist(text)
      setView(v)
      setText(v.text)
      setSaved(true)
    } catch (e) {
      setError(api.errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="web-door">
      <h4 className="web-door-title">{t('webDoorTitle')}</h4>
      <p className="hint">{t('webDoorHelp')}</p>
      <div className="field">
        <label htmlFor="set-web-blocklist">{t('webBlocklistLabel')}</label>
        <textarea
          id="set-web-blocklist"
          rows={5}
          spellCheck={false}
          value={text}
          placeholder={t('webBlocklistPlaceholder')}
          disabled={view === null}
          onChange={(e) => {
            setText(e.target.value)
            setSaved(false)
          }}
        />
        <span className="hint">{t('webBlocklistHint', { file: view?.file ?? 'web/blocked-hosts.txt' })}</span>
        {view?.unreadable && <p className="msg-err">{t('webBlocklistUnreadable')}</p>}
        {view && !dirty && view.invalid.length > 0 && (
          <p className="msg-err">{t('webBlocklistInvalid', { lines: view.invalid.map((l) => `${l.line} (${l.text})`).join(', ') })}</p>
        )}
        <div className="row" style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
          <span className="hint">
            {dirty ? t('webBlocklistDirty') : view ? t('webBlocklistStatus', { n: view.entries }) : ''}
            {saved && !dirty ? ` — ${t('webBlocklistSaved')}` : ''}
          </span>
          <div className="row" style={{ gap: 8 }}>
            <button className="btn small" type="button" onClick={() => setLogOpen(true)}>
              {t('webLogButton')}
            </button>
            <button className="btn small primary" type="button" disabled={!dirty || busy} onClick={() => void save()}>
              {t('webBlocklistSave')}
            </button>
          </div>
        </div>
        {error && <p className="msg-err">{error}</p>}
      </div>
      {logOpen && <WebLogDialog onClose={() => setLogOpen(false)} />}
    </div>
  )
}

function WebLogDialog({ onClose }: { onClose: () => void }) {
  const { t, lang } = useI18n()
  const [problems, setProblems] = useState(false)
  const [entries, setEntries] = useState<WebAccessEntry[] | null>(null)
  const [total, setTotal] = useState(0)
  const [error, setError] = useState('')
  const [tick, setTick] = useState(0)

  useEffect(() => {
    let alive = true
    setError('')
    api
      .getWebLog(LOG_SHOWN, problems)
      .then((r) => {
        if (!alive) return
        setEntries(r.entries)
        setTotal(r.total)
      })
      .catch((e) => alive && setError(api.errorMessage(e)))
    return () => {
      alive = false
    }
  }, [problems, tick])

  const clear = async () => {
    if (!window.confirm(t('webLogClearConfirm'))) return
    try {
      await api.clearWebLog()
      setTick((n) => n + 1)
    } catch (e) {
      setError(api.errorMessage(e))
    }
  }

  const when = (iso: string): string => {
    const d = new Date(iso)
    return Number.isNaN(d.getTime()) ? iso : d.toLocaleString(lang === 'fr' ? 'fr-FR' : 'en-GB')
  }

  // Ouvert depuis les Réglages, qui sont eux-mêmes un dialogue : rendu à part
  // (portail), comme le guide SearXNG — un dialogue n'est jamais imbriqué dans un autre.
  return createPortal(
    <Dialog title={t('webLogTitle')} onClose={onClose} wide>
      <p className="hint">{t('webLogIntro', { keep: LOG_KEEP })}</p>
      <Toggle label={t('webLogProblemsOnly')} checked={problems} onChange={setProblems} />
      <div className="row" style={{ justifyContent: 'flex-end', flexWrap: 'wrap', gap: 8, margin: '8px 0' }}>
        <div className="row" style={{ gap: 8 }}>
          <button className="btn small" type="button" onClick={() => setTick((n) => n + 1)}>
            {t('webLogRefresh')}
          </button>
          <button className="btn small danger" type="button" onClick={() => void clear()}>
            {t('webLogClear')}
          </button>
        </div>
      </div>
      {error && <p className="msg-err">{error}</p>}
      {entries !== null && entries.length === 0 && <p className="hint">{t('webLogEmpty')}</p>}
      {entries !== null && entries.length > 0 && (
        <>
          <p className="hint">{t('webLogShown', { shown: entries.length, total })}</p>
          <ol className="turn-log web-log">
            {entries.map((e, i) => (
              <li key={`${e.ts}-${i}`} className={`turn-entry web-log-${e.outcome}`}>
                <div className="turn-head">
                  <time dateTime={e.ts}>{when(e.ts)}</time>
                  <span className="turn-outcome">
                    {t(e.kind === 'search' ? 'webLogKindSearch' : 'webLogKindOpen')} · {t(OUTCOME_KEY[e.outcome] ?? 'webLogOutcomeFailed')}
                  </span>
                  {e.who && <span className="turn-count">{e.who}</span>}
                  {e.engine && <span className="turn-count">{e.engine}</span>}
                  {typeof e.ms === 'number' && <span className="turn-count">{e.ms} ms</span>}
                </div>
                <p className="web-log-target">{e.target}</p>
                {e.detail && <p className="turn-error">{e.detail}</p>}
              </li>
            ))}
          </ol>
        </>
      )}
    </Dialog>,
    document.body,
  )
}
