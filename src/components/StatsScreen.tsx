import { useEffect, useMemo, useState } from 'react'
import * as api from '../lib/api'
import { addDays, daysBetween } from '../lib/taskDue'
import { cyclesWord, formatDateTime, formatWeekRange, weekdayName } from '../lib/format'
import {
  suggestInterval,
  onTimeShare,
  summarizeCadence,
  SUGGESTION_WINDOW_DAYS,
  type CadenceSuggestion,
} from '../lib/cadence'
import type { Task } from '../lib/types'
import { useI18n } from '../lib/i18n'
import { useBackClose, useDialog } from '../lib/useDialog'
import { readParam, stripParam } from '../lib/urlParams'
import { latestWeekEnd } from '../lib/weeklyReport'
import type { Language } from '../lib/i18n/types'
import {
  busiestWeekday,
  dedupeCompletionGroups,
  filterByRange,
  inactiveMembers,
  missedCyclesSummary,
  mostNeglectedTask,
  onTimeRate,
  weeklyTrend,
  type OnTimeRate,
  type StatsRange,
} from '../lib/stats'
import { DurationPrompt } from './DurationPrompt'
import { useApp } from '../state/AppState'
import { useToast } from './Toast'
import { ChartIcon, StarIcon } from './Icons'
import type { StatsCompletion } from '../lib/api'
import { weekStartOf, weeklyMinutesByPerson } from '../lib/balance'
import { lastReportableWeek, WeeklyReport } from './WeeklyReport'
import { CadenceSuggestionItem, DISMISS_DAYS, readDismissed, writeDismissed } from './CadenceSuggestionItem'

/** How many of a task's completion timestamps to list before just counting
 *  the rest - a task done daily for a year is 300+ rows, not a list anyone
 *  wants to scroll through to find out they did it a lot. */
const MAX_TIMESTAMPS_SHOWN = 20

interface TaskBreakdown {
  taskId: string
  title: string
  count: number
  /** Sum of points_awarded across every one of this person's completions of
   *  this task - not count * the task's current point value, which would be
   *  wrong the moment that value ever changed. */
  points: number
  /** Most recent first. */
  timestamps: string[]
}

/**
 * Every task one person has completed - how many times, and how many points
 * that added up to - opened by tapping their row in the leaderboard. Laid
 * out as a table rather than prose (task | times | points) so the numbers
 * are scannable at a glance instead of each needing its own sentence; a
 * recurring task's repeat count falls out of the same grouping as a
 * one-time task's single completion, no special-casing needed. Each row
 * expands (the same native <details> the completed-tasks list already
 * uses) to the exact date and time of every occurrence, since that detail
 * is still there for whoever wants it - just not in the way of everyone
 * else's first glance at the totals.
 */
function PersonStatsSheet({
  name,
  breakdown,
  onTime,
  language,
  onClose,
}: {
  name: string
  breakdown: TaskBreakdown[]
  onTime: OnTimeRate | null
  language: Language
  onClose: () => void
}) {
  const { t } = useI18n()
  const { titleId, dialogProps } = useDialog<HTMLDivElement>(onClose)
  const totalCount = breakdown.reduce((sum, task) => sum + task.count, 0)
  const totalPoints = breakdown.reduce((sum, task) => sum + task.points, 0)

  return (
    <div className="sheet-backdrop" onClick={onClose} role="presentation">
      <div className="sheet" {...dialogProps} onClick={(event) => event.stopPropagation()}>
        <h2 id={titleId}>{name}</h2>

        {onTime?.percent != null && (
          <p className="muted small">
            {onTime.percent}% {t.stats.onTimeOfDoneLabel}
          </p>
        )}

        {breakdown.length === 0 ? (
          <p className="muted">{t.stats.breakdownEmpty}</p>
        ) : (
          <div className="stats-breakdown">
            <div className="stats-breakdown-row stats-breakdown-header">
              <span>{t.stats.columnTask}</span>
              <span>{t.stats.columnTimes}</span>
              <span>{t.stats.columnPoints}</span>
            </div>

            {breakdown.map((task) => (
              <details key={task.taskId} className="stats-breakdown-details">
                <summary className="stats-breakdown-row stats-breakdown-summary">
                  <span className="stats-breakdown-title">{task.title}</span>
                  <span>{task.count}</span>
                  <span>{task.points}</span>
                </summary>
                <ul className="history-list" tabIndex={0}>
                  {task.timestamps.slice(0, MAX_TIMESTAMPS_SHOWN).map((iso, index) => (
                    <li key={index} className="history-row">
                      <span className="history-date">{formatDateTime(iso, language)}</span>
                    </li>
                  ))}
                </ul>
                {task.count > MAX_TIMESTAMPS_SHOWN && (
                  <p className="muted small">{t.stats.moreCompletions(task.count - MAX_TIMESTAMPS_SHOWN)}</p>
                )}
              </details>
            ))}

            <div className="stats-breakdown-row stats-breakdown-total">
              <span>{t.stats.total}</span>
              <span>{totalCount}</span>
              <span>{totalPoints}</span>
            </div>
          </div>
        )}

        <div className="sheet-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            {t.common.close}
          </button>
        </div>
      </div>
    </div>
  )
}

/** Points, completion counts, and "who did what" for the current space. */
export function StatsScreen() {
  const { currentSpace, today, people, session, tasks, pauses, isPaused } = useApp()
  const { t, language } = useI18n()
  const toast = useToast()
  const [completions, setCompletions] = useState<StatsCompletion[] | null>(null)
  const [memberIds, setMemberIds] = useState<string[] | null>(null)
  const [skips, setSkips] = useState<{ task_id: string; skipped_on: string; prev_due_date: string }[]>([])
  const [dismissed, setDismissed] = useState<Record<string, string>>(readDismissed)
  const [selected, setSelected] = useState<{ userId: string; name: string } | null>(null)
  // A handful of widgets keep their own fixed lookback (last 7 days, the
  // 6-week trend, "when was this person last active") regardless of this -
  // see filterByRange().
  const [range, setRange] = useState<StatsRange>('all')
  // The weekly report, over this screen: the Saturday-evening notification
  // opens straight onto it (?week=<that Saturday>), and a row below opens it
  // on the latest week. Back returns to the stats.
  const [reportWeek, setReportWeek] = useState<string | null>(() => {
    const requested = readParam('week')
    if (!requested || !/^\d{4}-\d{2}-\d{2}$/.test(requested)) return null
    const latest = lastReportableWeek(today)
    return requested > latest ? latest : latestWeekEnd(requested)
  })
  useEffect(() => stripParam('week'), [])
  useBackClose(() => setReportWeek(null), reportWeek !== null)

  useEffect(() => {
    if (!currentSpace) return
    let cancelled = false
    setCompletions(null)
    setMemberIds(null)
    Promise.all([
      api.fetchStatsCompletions(currentSpace.id),
      api.fetchMembers(currentSpace.id),
      api.fetchStatsSkips(currentSpace.id),
    ])
      .then(([rows, members, skipRows]) => {
        if (cancelled) return
        setCompletions(rows)
        setSkips(skipRows)
        setMemberIds(members.map((member) => member.user_id))
      })
      .catch((cause) => {
        toast.showError(cause)
        if (!cancelled) {
          setCompletions([])
          setMemberIds([])
        }
      })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentSpace?.id])

  // The range toggle narrows most "how did we do" widgets to this calendar
  // month - see filterByRange() for which ones keep their own fixed window
  // instead (the trailing-7-day tile, the weekly trend, last-active dates).
  const rangedCompletions = useMemo(
    () => filterByRange(completions ?? [], range, today),
    [completions, range, today],
  )

  const stats = useMemo(() => {
    if (!completions) return null

    const byPerson = new Map<string, { count: number; points: number }>()
    const byTask = new Map<string, { title: string; count: number }>()
    let last7Days = 0

    for (const row of rangedCompletions) {
      const person = byPerson.get(row.user_id) ?? { count: 0, points: 0 }
      person.count += 1
      person.points += row.points_awarded
      byPerson.set(row.user_id, person)
    }

    // Always the full history, independent of the range toggle - a fixed
    // reference point to compare the selected range against.
    for (const row of dedupeCompletionGroups(completions)) {
      if (daysBetween(row.completed_on, today) < 7) last7Days += 1
    }

    // A completion credited to several people at once inserts one row per
    // person, all sharing completion_group - it happened once, so anything
    // counting physical events (not personal credit) counts that once too.
    const events = dedupeCompletionGroups(rangedCompletions)
    for (const row of events) {
      const taskKey = row.task_id
      const task = byTask.get(taskKey) ?? { title: row.task?.title ?? '?', count: 0 }
      task.count += 1
      byTask.set(taskKey, task)
    }

    const leaderboard = [...byPerson.entries()].sort((a, b) => b[1].points - a[1].points)
    const topTask = [...byTask.values()].sort((a, b) => b.count - a.count)[0] ?? null
    // Points, not task count, so a hard task pulls its own weight - it can
    // be worth as much as several easy ones.
    const totalPoints = [...byPerson.values()].reduce((sum, entry) => sum + entry.points, 0)

    return { leaderboard, topTask, total: events.length, last7Days, totalPoints }
  }, [completions, rangedCompletions, today])

  // Each of these is independent of the others and of `stats` above - a
  // separate small computation over the same completions, rather than one
  // large block that would need re-reading as a whole to change any one of
  // them. weeklyTrend and inactiveMembers keep the full history regardless of
  // the range toggle - see the note by `range` above.
  const trend = useMemo(() => weeklyTrend(completions ?? [], today), [completions, today])
  // At least 1, so an all-zero trend still renders flat bars instead of
  // dividing by zero.
  const weekChartMax = useMemo(() => Math.max(1, ...trend.map((week) => week.count)), [trend])
  const neglected = useMemo(() => mostNeglectedTask(rangedCompletions), [rangedCompletions])
  const busiestDay = useMemo(() => busiestWeekday(rangedCompletions), [rangedCompletions])
  const inactive = useMemo(
    () =>
      inactiveMembers(
        memberIds ?? [],
        completions ?? [],
        today,
        currentSpace ? { pauses, spaceId: currentSpace.id } : undefined,
      ),
    [memberIds, completions, today, pauses, currentSpace],
  )
  // Done early / on time / late / skipped / missed, over the range toggle.
  const spaceTasks = useMemo(() => tasks.filter((task) => task.space_id === currentSpace?.id), [tasks, currentSpace])
  const timing = useMemo(
    () =>
      summarizeCadence(
        spaceTasks,
        completions ?? [],
        skips,
        today,
        range === 'month' ? `${today.slice(0, 7)}-01` : null,
        isPaused,
      ).total,
    [spaceTasks, completions, skips, today, range, isPaused],
  )
  const timingTotal = timing.early + timing.onTime + timing.late + timing.skipped + timing.missed
  // Out of everything that fell due - a missed cycle counts against it, so
  // it can no longer read 100% beside a list of missed cycles.
  const onTimePercent = onTimeShare(timing)

  // Interval changes worth offering - always over the last 60 days, whatever
  // the range toggle says, so one quiet month cannot hide or invent a trend.
  // Minutes of work this week, per person - by time, not points, so it reads
  // as what the house did together rather than a scoreboard.
  const balance = useMemo(() => {
    const durations = new Map(tasks.map((task) => [task.id, task.duration_minutes]))
    const { total, byPerson } = weeklyMinutesByPerson(completions ?? [], (id) => durations.get(id), weekStartOf(today), today)
    return { total, people: [...byPerson.entries()].filter(([, minutes]) => minutes > 0).sort((a, b) => b[1] - a[1]) }
  }, [completions, tasks, today])

  const suggestions = useMemo(() => {
    const { byTask } = summarizeCadence(
      spaceTasks,
      completions ?? [],
      skips,
      today,
      addDays(today, -SUGGESTION_WINDOW_DAYS),
      isPaused,
    )
    return spaceTasks
      .map((task) => ({ task, suggestion: suggestInterval(task, byTask.get(task.id)) }))
      .filter((item): item is { task: Task; suggestion: CadenceSuggestion } => item.suggestion !== null)
      .filter(({ task }) => !dismissed[task.id] || daysBetween(dismissed[task.id], today) >= DISMISS_DAYS)
  }, [spaceTasks, completions, skips, today, isPaused, dismissed])

  function dismissSuggestion(taskId: string) {
    const next = { ...dismissed, [taskId]: today }
    setDismissed(next)
    writeDismissed(next)
  }

  const missedCycles = useMemo(
    () => missedCyclesSummary(rangedCompletions, tasks, today, isPaused),
    [rangedCompletions, tasks, today, isPaused],
  )

  const selectedBreakdown = useMemo<TaskBreakdown[]>(() => {
    if (!selected) return []
    const byTask = new Map<string, TaskBreakdown>()
    for (const row of rangedCompletions) {
      if (row.user_id !== selected.userId) continue
      const entry = byTask.get(row.task_id) ?? {
        taskId: row.task_id,
        title: row.task?.title ?? '?',
        count: 0,
        points: 0,
        timestamps: [],
      }
      entry.count += 1
      entry.points += row.points_awarded
      entry.timestamps.push(row.created_at)
      byTask.set(row.task_id, entry)
    }
    return [...byTask.values()]
      .map((entry) => ({ ...entry, timestamps: [...entry.timestamps].sort((a, b) => b.localeCompare(a)) }))
      .sort((a, b) => b.points - a.points)
  }, [rangedCompletions, selected])

  const selectedOnTime = useMemo(() => {
    if (!selected) return null
    return onTimeRate(rangedCompletions.filter((row) => row.user_id === selected.userId))
  }, [rangedCompletions, selected])

  if (reportWeek) {
    return (
      <WeeklyReport
        weekEnd={reportWeek}
        completions={completions}
        skips={skips}
        onWeekChange={setReportWeek}
        onClose={() => setReportWeek(null)}
      />
    )
  }

  function personName(userId: string): string {
    if (userId === session?.user.id) return t.space.you
    const person = people.get(userId)
    return person?.display_name || person?.email || t.task.someoneElse
  }

  if (!currentSpace) return null

  return (
    <div className="screen fade-in">
      <header className="screen-header">
        <h1>{t.stats.title}</h1>
      </header>

      <ul className="menu-list report-entry">
        <li>
          <button type="button" className="menu-row" onClick={() => setReportWeek(latestWeekEnd(today))}>
            <span className="menu-row-title">{t.report.open}</span>
            <span className="menu-row-detail">{formatWeekRange(addDays(latestWeekEnd(today), -6), latestWeekEnd(today), language)}</span>
          </button>
        </li>
      </ul>

      <div className="segmented" role="tablist" aria-label={t.stats.rangeAria}>
        <button
          type="button"
          role="tab"
          aria-selected={range === 'month'}
          className={range === 'month' ? 'segment segment-active' : 'segment'}
          onClick={() => setRange('month')}
        >
          {t.stats.rangeMonth}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={range === 'all'}
          className={range === 'all' ? 'segment segment-active' : 'segment'}
          onClick={() => setRange('all')}
        >
          {t.stats.rangeAllTime}
        </button>
      </div>

      {!stats ? (
        <p className="muted">{t.common.loading}</p>
      ) : (completions?.length ?? 0) === 0 && missedCycles.total === 0 ? (
        // Checked against the full, unranged history - a household with
        // plenty of past activity but nothing yet this month should see that
        // month's cards read empty, not the "not enough data yet" message
        // meant for a genuinely blank space. A recurring task can also rack
        // up missed cycles while sitting untouched, with zero completions
        // ever logged for it - that is itself the finding this screen exists
        // to surface, not a reason to hide behind the empty state either.
        <div className="empty-state">
          <ChartIcon size={40} />
          <p>{t.stats.noData}</p>
        </div>
      ) : (
        <>
          <h2 className="stats-section-title">{t.stats.sectionActivity}</h2>

          {balance.total > 0 && (
            <section className="card house-balance" aria-label={t.stats.balanceTitle}>
              <h3>{t.stats.balanceTitle}</h3>
              <p className="house-balance-total">{t.stats.balanceTogether(t.stats.balanceMinutes(balance.total), balance.people.length)}</p>
              {balance.people.length > 1 && (
                <div className="balance-bar" aria-hidden="true">
                  {balance.people.map(([userId, minutes], index) => (
                    <div
                      key={userId}
                      className={`balance-seg balance-seg-${index % 4}`}
                      style={{ width: `${(minutes / balance.total) * 100}%` }}
                    />
                  ))}
                </div>
              )}
              <ul className="balance-legend">
                {balance.people.map(([userId, minutes], index) => (
                  <li key={userId}>
                    <span className={`balance-dot balance-seg-${index % 4}`} aria-hidden="true" />
                    <span>{personName(userId)}</span>
                    <span className="muted">{t.stats.balanceMinutes(minutes)}</span>
                  </li>
                ))}
              </ul>
              <p className="muted small">{t.stats.balanceNote}</p>
              <DurationPrompt />
            </section>
          )}

          <section className="card">
            <h3>{t.stats.byPerson}</h3>
            <ul className="leaderboard">
              {stats.leaderboard.map(([userId, entry], index) => {
                const name = personName(userId)
                // How much of the household's total effort this person
                // contributed, weighted by points rather than task count -
                // only meaningful to show once there is someone to compare
                // against.
                const share = stats.totalPoints > 0 ? Math.round((entry.points / stats.totalPoints) * 100) : 0
                return (
                  <li key={userId} className="leaderboard-row">
                    <button
                      type="button"
                      className="leaderboard-row-button"
                      onClick={() => setSelected({ userId, name })}
                      aria-label={t.stats.breakdownAria(name)}
                    >
                      <span className="leaderboard-rank">{index + 1}</span>
                      <span className="leaderboard-name">{name}</span>
                      <span className="leaderboard-points">
                        <StarIcon size={13} /> {entry.points}
                      </span>
                      <span className="muted small">{t.stats.completionsCount(entry.count)}</span>
                      {stats.leaderboard.length > 1 && (
                        <div className="contribution-bar">
                          <div className="contribution-track" aria-hidden="true">
                            <div className="contribution-fill" style={{ width: `${share}%` }} />
                          </div>
                          <span className="contribution-share">{share}%</span>
                        </div>
                      )}
                    </button>
                  </li>
                )
              })}
            </ul>
          </section>

          <section className="card stat-tiles">
            <div className="stat-tile">
              <span className="points-value">{stats.total}</span>
              <span className="points-label">{range === 'all' ? t.stats.allTime : t.stats.rangeMonth}</span>
            </div>
            <div className="stat-tile">
              <span className="points-value">{stats.last7Days}</span>
              <span className="points-label">{t.stats.last7Days}</span>
            </div>
            {onTimePercent != null && (
              <div className="stat-tile">
                <span className="points-value">{onTimePercent}%</span>
                <span className="points-label">{t.stats.onTimeLabel}</span>
              </div>
            )}
          </section>

          {timingTotal > 0 && (
            <section className="card">
              <h3>{t.stats.timingTitle}</h3>
              <ul className="timing-list">
                {(['early', 'onTime', 'late', 'skipped', 'missed'] as const).map((kind) => (
                  <li key={kind} className={`timing-row timing-${kind}`}>
                    <span>{t.stats.timing[kind]}</span>
                    <div className="timing-track" aria-hidden="true">
                      <div className="timing-fill" style={{ width: `${Math.round((timing[kind] / timingTotal) * 100)}%` }} />
                    </div>
                    <span className="timing-count">{timing[kind]}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {suggestions.length > 0 && (
            <section className="card cadence-suggestions">
              <h3>{t.stats.suggestionsTitle}</h3>
              <ul className="suggestion-list">
                {suggestions.map(({ task, suggestion }) => (
                  <CadenceSuggestionItem key={task.id} task={task} suggestion={suggestion} onDismiss={() => dismissSuggestion(task.id)} />
                ))}
              </ul>
            </section>
          )}

          {stats.topTask && (
            <section className="card">
              <h3>{t.stats.topTask}</h3>
              <p className="muted">{stats.topTask.title} · {t.stats.completionsCount(stats.topTask.count)}</p>
            </section>
          )}

          {(neglected || missedCycles.total > 0 || inactive.length > 0) && (
            <>
              <h2 className="stats-section-title">{t.stats.sectionAttention}</h2>

              {neglected && (
                <section className="card card-warning">
                  <h3>{t.stats.neglectedTaskTitle}</h3>
                  <p className="muted">{t.stats.neglectedTaskBody(neglected.title, neglected.avgDaysLate)}</p>
                </section>
              )}

              {missedCycles.total > 0 && (
                <section className="card card-warning">
                  <h3>{t.stats.missedCyclesTitle}</h3>
                  <ul className="history-list" tabIndex={0}>
                    {missedCycles.byTask.map((entry) => {
                      // byTask is sorted worst-first, so the first entry's
                      // count is always the scale each bar is relative to.
                      const width = Math.round((entry.missed / missedCycles.byTask[0].missed) * 100)
                      return (
                        <li key={entry.taskId} className="missed-cycles-row">
                          <span>{entry.title}</span>
                          <div className="missed-cycles-track" aria-hidden="true">
                            <div className="missed-cycles-fill" style={{ width: `${width}%` }} />
                          </div>
                          <span className="missed-cycles-count">{cyclesWord(entry.missed, language)}</span>
                        </li>
                      )
                    })}
                  </ul>
                </section>
              )}

              {inactive.length > 0 && (
                <section className="card card-warning">
                  <h3>{t.stats.inactiveTitle}</h3>
                  <ul className="history-list" tabIndex={0}>
                    {inactive.map((entry) => (
                      <li key={entry.userId} className="history-row">
                        <span>{personName(entry.userId)}</span>
                        <span className="muted small">
                          {entry.daysSinceLastCompletion == null
                            ? t.stats.neverActive
                            : t.stats.inactiveDays(entry.daysSinceLastCompletion)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </>
          )}

          <h2 className="stats-section-title">{t.stats.sectionTrends}</h2>

          <section className="card">
            <h3>{t.stats.weeklyTrendTitle}</h3>
            <div className="week-chart" role="img" aria-label={t.stats.weeklyTrendTitle} tabIndex={0}>
              {/* weeklyTrend() itself returns oldest-first (its own documented
                  contract); rendered newest-first instead, so the current
                  week - the one column anyone actually opens this for - sits
                  at the scroll container's start edge and needs no scrolling
                  to see, regardless of reading direction. */}
              {[...trend].reverse().map((week) => {
                const height = Math.round((week.count / weekChartMax) * 100)
                return (
                  <div key={week.weeksAgo} className="week-chart-col">
                    {/* The bar's height is a share of its own track only -
                        measured against the whole column, which also holds the
                        labels, the tallest bars got squeezed to fit and lost
                        their proportions. The count rides on top of the bar. */}
                    <div className="week-chart-track">
                      <div className="week-chart-bar" style={{ height: `${height}%` }}>
                        <span className="week-chart-value">{week.count}</span>
                      </div>
                    </div>
                    <span className="week-chart-label">{t.stats.weeksAgoLabel(week.weeksAgo)}</span>
                  </div>
                )
              })}
            </div>
          </section>

          {busiestDay && (
            <section className="card">
              <h3>{t.stats.busiestDayTitle}</h3>
              <p className="muted">{t.stats.busiestDayBody(weekdayName(busiestDay.weekday, language), busiestDay.count)}</p>
            </section>
          )}
        </>
      )}

      {selected && (
        <PersonStatsSheet
          name={selected.name}
          breakdown={selectedBreakdown}
          onTime={selectedOnTime}
          language={language}
          onClose={() => setSelected(null)}
        />
      )}
    </div>
  )
}
