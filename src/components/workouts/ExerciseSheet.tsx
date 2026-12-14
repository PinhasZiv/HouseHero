import { useState, type FormEvent } from 'react'
import { errorMessage } from '../../lib/errors'
import { useI18n } from '../../lib/i18n'
import { animationFor } from '../../lib/workouts/animations'
import { EXERCISES, type Prescription } from '../../lib/workouts/program'
import { isVideoUrl } from '../../lib/workouts/today'
import { useDialog } from '../../lib/useDialog'
import { ExerciseAnimation } from './ExerciseAnimation'

interface ExerciseSheetProps {
  prescription: Prescription
  videoUrl: string | null
  /** The person said they are away from the gym today: lead with the home version. */
  awayFromGym?: boolean
  onSaveVideo: (url: string) => Promise<void>
  onRemoveVideo: () => Promise<void>
  onClose: () => void
}

/**
 * One exercise, explained: how it is done (with a short looping drawing,
 * where there is one), what to watch for, the knee's
 * limit, what to do instead away from the gym, and a video. The person's own
 * video (one the physio sent, kept in the database) comes first; otherwise a
 * public demo video from the program is offered.
 */
export function ExerciseSheet({
  prescription,
  videoUrl,
  awayFromGym = false,
  onSaveVideo,
  onRemoveVideo,
  onClose,
}: ExerciseSheetProps) {
  const { t, language } = useI18n()
  const { titleId, dialogProps } = useDialog<HTMLDivElement>(onClose)
  const exercise = EXERCISES[prescription.exercise]
  const atHome = exercise.atHome
  const homeFirst = awayFromGym && atHome !== undefined
  const lead = homeFirst ? atHome : exercise
  const demo = (homeFirst ? atHome.demo : undefined) ?? exercise.demo
  // The drawing shows the exercise itself, so not when its home version leads.
  const animation = homeFirst ? undefined : animationFor(exercise.id)
  const [editing, setEditing] = useState(false)
  const [link, setLink] = useState(videoUrl ?? '')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function run(action: () => Promise<void>) {
    setBusy(true)
    setError(null)
    try {
      await action()
      setEditing(false)
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setBusy(false)
    }
  }

  function save(event: FormEvent) {
    event.preventDefault()
    if (!isVideoUrl(link)) {
      setError(t.workouts.exercise.badLink)
      return
    }
    void run(() => onSaveVideo(link.trim()))
  }

  return (
    <div className="sheet-backdrop" onClick={onClose} role="presentation">
      <div className="sheet exercise-sheet" {...dialogProps} onClick={(event) => event.stopPropagation()}>
        <h2 id={titleId}>{lead.name[language]}</h2>
        {homeFirst && <p className="muted small">{t.workouts.exercise.instead(exercise.name[language])}</p>}
        <p className="exercise-dose">
          <span className="muted">{t.workouts.exercise.dose}: </span>
          <b>{prescription.dose[language]}</b>
        </p>

        <h3 className="exercise-heading">{t.workouts.exercise.how}</h3>
        <p>{lead.how[language]}</p>
        {exercise.perSide && <p className="muted small">{t.workouts.exercise.perSide}</p>}
        {animation && <ExerciseAnimation animation={animation} name={exercise.name[language]} />}

        {exercise.cues.length > 0 && (
          <>
            <h3 className="exercise-heading">{t.workouts.exercise.cues}</h3>
            <ul className="exercise-cues">
              {exercise.cues.map((cue) => (
                <li key={cue.en}>{cue[language]}</li>
              ))}
            </ul>
          </>
        )}

        {exercise.limit && (
          <p className="status status-warn">
            <b>{t.workouts.exercise.limit}: </b>
            {exercise.limit[language]}
          </p>
        )}

        {atHome && (
          <section className="exercise-alt">
            <h3 className="exercise-heading">{homeFirst ? t.workouts.exercise.atGym : t.workouts.exercise.atHome}</h3>
            <p>
              <b>{(homeFirst ? exercise : atHome).name[language]}: </b>
              {(homeFirst ? exercise : atHome).how[language]}
            </p>
          </section>
        )}

        <h3 className="exercise-heading">{t.workouts.exercise.video}</h3>
        {!videoUrl && demo && !editing ? (
          <div className="exercise-video-demo">
            <div className="exercise-video-actions">
              <a className="btn btn-primary" href={demo} target="_blank" rel="noopener noreferrer">
                {t.workouts.exercise.watchDemo}
              </a>
              <button type="button" className="btn btn-ghost" onClick={() => setEditing(true)} disabled={busy}>
                {t.workouts.exercise.addOwn}
              </button>
            </div>
            <p className="muted small">{t.workouts.exercise.demoNote}</p>
          </div>
        ) : videoUrl && !editing ? (
          <div className="exercise-video-actions">
            <a className="btn btn-primary" href={videoUrl} target="_blank" rel="noopener noreferrer">
              {t.workouts.exercise.watch}
            </a>
            <button type="button" className="btn btn-ghost" onClick={() => setEditing(true)} disabled={busy}>
              {t.workouts.exercise.changeLink}
            </button>
          </div>
        ) : (
          <form className="exercise-video-form" onSubmit={save}>
            {!videoUrl && <p className="muted small">{t.workouts.exercise.noVideo}</p>}
            <label className="field">
              <span>{t.workouts.exercise.videoLink}</span>
              <input
                type="url"
                inputMode="url"
                dir="ltr"
                value={link}
                onChange={(event) => setLink(event.target.value)}
                placeholder="https://"
                maxLength={1000}
                autoComplete="off"
              />
            </label>
            <div className="sheet-actions">
              <button type="submit" className="btn btn-primary" disabled={busy || link.trim() === ''}>
                {t.workouts.exercise.saveLink}
              </button>
              {videoUrl && (
                <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void run(onRemoveVideo)}>
                  {t.workouts.exercise.removeLink}
                </button>
              )}
            </div>
          </form>
        )}

        {error && (
          <p className="error-text" role="alert">
            {error}
          </p>
        )}

        <button type="button" className="btn btn-ghost exercise-close" onClick={onClose}>
          {t.workouts.exercise.close}
        </button>
      </div>
    </div>
  )
}
