// Le menu « Activités » (server/lib/activities.ts) — ce qu'un personnage fait
// au-delà de la conversation. Deux sections :
//  - À deux : vous les lancez avec le personnage affiché ;
//  - En solo : le personnage autonome les lance lui-même pendant ses tours,
//    seulement celles que vous autorisez, une par une.
// Et les vôtres : un nom, qui la lance, les outils qu'elle demande, et ses
// règles en mots simples (un fichier texte, data/activities/<id>.md).
import { useEffect, useState } from 'react'
import * as api from '../api'
import { useI18n, type Key, type Vars } from '../i18n'
import type { ActivityInfo, ActivityNeed, CharacterMeta, CurrentActivity } from '../../../shared/types'
import Dialog from './Dialog'
import Toggle from './Toggle'

const BUILTIN_TEXT: Record<string, { name: Key; description: Key }> = {
  'web-reading': { name: 'activityWebReadingName', description: 'activityWebReadingDesc' },
  journal: { name: 'activityJournalName', description: 'activityJournalDesc' },
  fusion: { name: 'activityFusionName', description: 'activityFusionDesc' },
}
const NEED_KEY: Record<ActivityNeed, Key> = {
  webSearch: 'activityNeedWebSearch',
  webOpen: 'activityNeedWebOpen',
  files: 'activityNeedFiles',
  memory: 'activityNeedMemory',
}
const NEEDS: ActivityNeed[] = ['webSearch', 'webOpen', 'files', 'memory']

type T = (key: Key, vars?: Vars) => string

/** Le nom affiché : traduit pour une activité fournie, tel qu'écrit pour une des vôtres. */
export function activityName(a: { id: string; name: string; builtin?: boolean }, t: T): string {
  const known = a.builtin !== false ? BUILTIN_TEXT[a.id] : undefined
  return known ? t(known.name) : a.name
}

function activityDescription(a: ActivityInfo, t: T): string {
  const known = a.builtin ? BUILTIN_TEXT[a.id] : undefined
  return known ? t(known.description) : a.description
}

interface Props {
  /** Le personnage affiché : c'est avec lui qu'une activité à deux se lance. */
  character: CharacterMeta | null
  chatId: string | null
  onClose: () => void
  /** L'activité du personnage affiché a changé (lancée, terminée) : le plateau suit. */
  onCurrentChanged: () => void
}

interface Form {
  name: string
  description: string
  solo: boolean
  duo: boolean
  needs: ActivityNeed[]
  rules: string
}

const EMPTY_FORM: Form = { name: '', description: '', solo: false, duo: true, needs: [], rules: '' }

export default function ActivitiesDialog({ character, chatId, onClose, onCurrentChanged }: Props) {
  const { t } = useI18n()
  const [list, setList] = useState<ActivityInfo[] | null>(null)
  const [current, setCurrent] = useState<CurrentActivity | null>(null)
  // null : la liste ; une chaîne : le formulaire ('' = créer, un id = modifier la sienne).
  const [editing, setEditing] = useState<string | null>(null)
  const [form, setForm] = useState<Form>(EMPTY_FORM)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const characterId = character?.id ?? null

  const reload = async (): Promise<void> => {
    const r = await api.listActivities()
    setList(r.activities)
    setCurrent(characterId ? (await api.getCurrentActivity(characterId)).current : null)
  }

  useEffect(() => {
    reload().catch((e) => setError(api.errorMessage(e)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [characterId])

  const run = async (work: () => Promise<void>): Promise<void> => {
    setBusy(true)
    setError('')
    try {
      await work()
    } catch (e) {
      setError(api.errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  const missingText = (a: ActivityInfo): string =>
    a.missing.length > 0 ? t('activityMissing', { needs: a.missing.map((n) => t(NEED_KEY[n])).join(', ') }) : ''

  const start = (a: ActivityInfo): void =>
    void run(async () => {
      if (!characterId || !chatId) return
      await api.startActivity(characterId, a.id, chatId)
      onCurrentChanged()
      onClose()
    })

  const stop = (): void =>
    void run(async () => {
      if (!characterId) return
      await api.stopActivity(characterId)
      setCurrent(null)
      onCurrentChanged()
    })

  const edit = (a: ActivityInfo): void =>
    void run(async () => {
      const full = await api.getActivity(a.id)
      setForm({
        name: full.name,
        description: full.description,
        solo: full.modes.includes('solo'),
        duo: full.modes.includes('duo'),
        needs: full.needs,
        rules: full.rules,
      })
      setEditing(a.id)
    })

  const remove = (a: ActivityInfo): void => {
    if (!window.confirm(t('activityRemoveConfirm', { name: a.name }))) return
    void run(async () => {
      await api.removeActivity(a.id)
      await reload()
    })
  }

  const save = (): void =>
    void run(async () => {
      const input: api.ActivityInput = {
        name: form.name,
        description: form.description,
        modes: [...(form.solo ? (['solo'] as const) : []), ...(form.duo ? (['duo'] as const) : [])],
        needs: form.needs,
        rules: form.rules,
      }
      if (editing) await api.updateActivity(editing, input)
      else await api.createActivity(input)
      await reload()
      setEditing(null)
    })

  const row = (a: ActivityInfo, mode: 'solo' | 'duo') => (
    <li key={`${mode}-${a.id}`} className="activity-row">
      <div className="activity-text">
        <span className="activity-name">
          {activityName(a, t)}
          {!a.builtin && <span className="activity-own">{t('activityOwn')}</span>}
        </span>
        {activityDescription(a, t) && <span className="hint">{activityDescription(a, t)}</span>}
        {a.missing.length > 0 && <span className="hint activity-missing">{missingText(a)}</span>}
      </div>
      <div className="activity-actions">
        {mode === 'duo' ? (
          <button
            className="btn small primary"
            type="button"
            disabled={busy || !characterId || !chatId || a.missing.length > 0}
            onClick={() => start(a)}
          >
            {t('activityStartWith', { name: character?.name ?? '…' })}
          </button>
        ) : (
          <Toggle
            label={t('activityAllowSolo')}
            checked={a.soloAllowed}
            disabled={busy}
            onChange={(v) =>
              void run(async () => {
                await api.setActivitySolo(a.id, v)
                await reload()
              })
            }
          />
        )}
        {!a.builtin && (
          <>
            <button className="btn small" type="button" disabled={busy} onClick={() => edit(a)}>
              {t('edit')}
            </button>
            <button className="btn small" type="button" disabled={busy} onClick={() => remove(a)}>
              {t('activityRemove')}
            </button>
          </>
        )}
      </div>
    </li>
  )

  const formView = editing !== null
  const title = !formView ? t('activities') : editing ? t('activityEditTitle') : t('activityCreate')

  return (
    <Dialog
      title={title}
      onClose={onClose}
      wide
      footer={
        formView ? (
          <>
            <button className="btn" type="button" disabled={busy} onClick={() => setEditing(null)}>
              {t('cancel')}
            </button>
            <button className="btn primary" type="button" disabled={busy} onClick={save}>
              {t('save')}
            </button>
          </>
        ) : (
          <button
            className="btn primary"
            type="button"
            onClick={() => {
              setForm(EMPTY_FORM)
              setEditing('')
            }}
          >
            {t('activityCreate')}
          </button>
        )
      }
    >
      {error && <p className="msg-err">{error}</p>}

      {!formView && (
        <>
          {current && character && (
            <div className="activity-current">
              <span>
                {current.mode === 'duo'
                  ? t('activityCurrent', { name: character.name, activity: activityName({ ...current, builtin: undefined }, t) })
                  : t('activityCurrentSolo', { name: character.name, activity: activityName({ ...current, builtin: undefined }, t) })}
              </span>
              <button className="btn small" type="button" disabled={busy} onClick={stop}>
                {t('activityStop')}
              </button>
            </div>
          )}
          {!character && <p className="hint">{t('activitiesNoCharacter')}</p>}

          <h3 className="section-title">{t('activitiesDuo')}</h3>
          <p className="hint">{t('activitiesDuoHint')}</p>
          <ul className="activity-list">{(list ?? []).filter((a) => a.modes.includes('duo')).map((a) => row(a, 'duo'))}</ul>

          <h3 className="section-title">{t('activitiesSolo')}</h3>
          <p className="hint">{t('activitiesSoloHint')}</p>
          <ul className="activity-list">{(list ?? []).filter((a) => a.modes.includes('solo')).map((a) => row(a, 'solo'))}</ul>
        </>
      )}

      {formView && (
        <>
          <div className="field">
            <label htmlFor="act-name">{t('activityName')}</label>
            <input id="act-name" type="text" maxLength={60} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoFocus />
          </div>
          <div className="field">
            <label htmlFor="act-desc">{t('activityDescription')}</label>
            <input id="act-desc" type="text" maxLength={300} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </div>
          <div className="field">
            <label>{t('activityModes')}</label>
            <Toggle label={t('activityModeDuo')} checked={form.duo} onChange={(v) => setForm({ ...form, duo: v })} />
            <Toggle label={t('activityModeSolo')} checked={form.solo} onChange={(v) => setForm({ ...form, solo: v })} />
          </div>
          <div className="field">
            <label>{t('activityNeeds')}</label>
            {NEEDS.map((n) => (
              <Toggle
                key={n}
                label={t(NEED_KEY[n])}
                checked={form.needs.includes(n)}
                onChange={(v) => setForm({ ...form, needs: v ? [...form.needs, n] : form.needs.filter((x) => x !== n) })}
              />
            ))}
          </div>
          <div className="field">
            <label htmlFor="act-rules">{t('activityRules')}</label>
            <textarea id="act-rules" rows={8} maxLength={8000} value={form.rules} onChange={(e) => setForm({ ...form, rules: e.target.value })} />
            <span className="hint">{t('activityRulesHint', { file: 'data/activities/' })}</span>
          </div>
        </>
      )}
    </Dialog>
  )
}
