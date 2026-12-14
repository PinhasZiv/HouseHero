import { useState, type FormEvent } from 'react'
import { errorMessage } from '../../lib/errors'
import { useI18n } from '../../lib/i18n'
import { EXERCISES, type Prescription } from '../../lib/workouts/program'
import { isVideoUrl } from '../../lib/workouts/today'
import { useDialog } from '../../lib/useDialog'

interface ExerciseSheetProps {
  prescription: Prescription
  videoUrl: string | null
  onSaveVideo: (url: string) => Promise<void>
  onRemoveVideo: () => Promise<void>
  onClose: () => void
}

/**
 * One exercise, explained: how it is done, what to watch for, the knee's
 * limit, and the person's own demo video. The video link is theirs (one the
 * physio sent), kept in the database and never in the app's code.
 */
export function ExerciseSheet({ prescription, videoUrl, onSaveVideo, onRemoveVideo, onClose }: ExerciseSheetProps) {
  const { t, language } = useI18n()
  const { titleId, dialogProps } = useDialog<HTMLDivElement>(onClose)
  const exercise = EXERCISES[prescription.exercise]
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
        <h2 id={titleId}>{exercise.name[language]}</h2>
        <p className="exercise-dose">
          <span className="muted">{t.workouts.exercise.dose}: </span>
          <b>{prescription.dose[language]}</b>
        </p>

        <h3 className="exercise-heading">{t.workouts.exercise.how}</h3>
        <p>{exercise.how[language]}</p>
        {exercise.perSide && <p className="muted small">{t.workouts.exercise.perSide}</p>}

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

        <h3 className="exercise-heading">{t.workouts.exercise.video}</h3>
        {videoUrl && !editing ? (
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
