import type { Language } from './i18n/types'
import type { EndCondition, RecurrenceMode, TaskType } from './taskDue'

export interface Profile {
  id: string
  email: string | null
  display_name: string | null
  avatar_url: string | null
  timezone: string
  /**
   * Null until the person has been on a device once. Nullable rather than
   * defaulted so a browser-detected language is not overwritten by a server
   * default the moment they sign in.
   */
  language: Language | null
  lifetime_points: number
  spendable_points: number
  /** When the one evening plant reminder comes, in `timezone` (0019_plants). */
  plant_reminder_hour: number
  plant_reminder_minute: number
}

export interface Space {
  id: string
  name: string
  invite_code: string
  created_by: string
  created_at: string
}

export interface Member {
  space_id: string
  user_id: string
  role: 'owner' | 'member'
  joined_at: string
  profile: Pick<Profile, 'id' | 'display_name' | 'avatar_url' | 'email'> | null
}

export interface Task {
  id: string
  space_id: string
  title: string
  description: string | null
  task_type: TaskType
  recurrence_mode: RecurrenceMode | null
  interval_days: number | null
  weekly_days: number[] | null
  end_condition: EndCondition
  end_after_count: number | null
  end_date: string | null
  occurrences_completed: number
  points: number
  reminder_hour: number
  reminder_minute: number
  due_date: string
  last_completed_date: string | null
  /** Precise timestamp of the most recent completion - unlike
   *  last_completed_date (a plain day), this orders same-day completions
   *  against each other, for the completed-tasks section. */
  last_completed_at: string | null
  /** Everyone credited for the most recent completion - one id for a normal
   *  completion, several when it was logged as done by more than one person. */
  last_completed_by: string[] | null
  /** Who actually tapped Done for the most recent completion - may differ
   *  from last_completed_by when that credited someone else instead. */
  last_completed_actor: string | null
  /** The day this occurrence was last skipped ("not needed this time") -
   *  only meaningful for task_type 'recurring'. */
  last_skipped_date: string | null
  /** Who skipped it - mirrors last_completed_actor, so the client can decide
   *  whether to offer *this* viewer the undo-skip action without a round trip. */
  last_skipped_by: string | null
  is_done: boolean
  assigned_to: string | null
  created_by: string
  created_at: string
  /** Only meaningful for task_type 'time_limited' - see ReminderPolicy. */
  starts_at: string | null
  expires_at: string | null
  reminder_policy: ReminderPolicy | null
  cancelled_at: string | null
  expired_at: string | null
  /** Where it happens and about how long it takes (0022). Optional here
   *  because the columns are newer than most test fixtures; the database
   *  always returns them, as null until someone picks a value. */
  duration_minutes?: number | null
  /** Taken in turns (0028): completing it hands assigned_to to the next
   *  member. Missing only before that migration. */
  rotates?: boolean
}

export type ReminderPolicyMode = 'none' | 'start_only' | 'interval' | 'daily'

/**
 * How a time-limited task reminds someone inside its window. `mode: 'none'`
 * and a null reminder_policy on the task mean the same thing - no reminders -
 * kept as an explicit mode rather than always encoding "none" as null so the
 * form has something concrete to hold while someone is choosing.
 */
export interface ReminderPolicy {
  mode: ReminderPolicyMode
  /** Required when mode is 'interval'; the gap between repeats, in minutes -
   *  an hours-based cadence is stored pre-multiplied by 60. */
  intervalMinutes: number | null
  /** Display-only companion to intervalMinutes: which unit the form last
   *  showed it in. Scheduling only ever reads intervalMinutes itself. */
  intervalUnit: 'minutes' | 'hours' | null
  /** Required when mode is 'daily'; remind every this many days. */
  dailyIntervalDays: number | null
  /** Required when mode is 'daily'; the local time of day to remind at. */
  dailyHour: number | null
  dailyMinute: number | null
  /** An extra reminder this many minutes before expires_at, on top of
   *  whatever `mode` already sends - null means no extra reminder. */
  finalReminderMinutesBeforeExpiry: number | null
}

export interface TaskCompletion {
  id: string
  task_id: string
  space_id: string
  user_id: string
  points_awarded: number
  completed_on: string
  /** Non-null only for a "together" completion - every row of the same event shares this id. */
  completion_group: string | null
}

/**
 * One row in a task's permanent completion log. Unlike `tasks` (which only
 * ever holds the *latest* completion), this survives the day passing and
 * stays visible after the "completed today" badge is gone.
 */
export interface TaskHistoryEntry {
  id: string
  user_id: string
  points_awarded: number
  completed_on: string
  /** Non-null only for a "together" completion - every row of the same event shares this id, so the UI can collapse them into one entry. */
  completion_group: string | null
  created_at: string
  /** The task's due date when this completion happened - what tells which
   *  occurrences went by unhandled before it. */
  prev_due_date?: string | null
}

/** One skip of a recurring task's occurrence - no points, no credit to
 *  anyone else, so it is its own small shape rather than a TaskHistoryEntry
 *  with fields that would never apply. */
export interface TaskSkipEntry {
  id: string
  user_id: string
  skipped_on: string
  created_at: string
  prev_due_date?: string | null
}

/**
 * One person's personal deferral of one task's reminder. Snoozing never
 * touches the task itself - it only suppresses this one person's
 * notification until `snoozed_until`, so someone else in the same space
 * still sees the task as due and gets their own reminder normally.
 */
export interface TaskSnooze {
  task_id: string
  user_id: string
  snoozed_until: string
}

export type RewardKind = 'personal' | 'shared'

export interface Reward {
  id: string
  space_id: string
  title: string
  description: string | null
  /** For a shared reward, the weekly goal everyone fills together. */
  cost: number
  created_by: string
  created_at: string
  /** Missing only before 0026. */
  kind?: RewardKind
}

export type RedemptionStatus = 'pending' | 'approved' | 'rejected' | 'cancelled'

export interface RewardRedemption {
  id: string
  space_id: string
  reward_id: string | null
  reward_title: string
  cost: number
  requested_by: string
  approved_by: string | null
  status: RedemptionStatus
  requested_at: string
  decided_at: string | null
  kind?: RewardKind
  /** The week (its Sunday) a shared request draws on. */
  week_start?: string | null
  /** On an approved shared request: user id -> points they gave up. */
  shares?: Record<string, number> | null
}
