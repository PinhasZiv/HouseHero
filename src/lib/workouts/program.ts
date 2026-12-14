// The ski-prep program: phases, sessions and exercises, as static data.
//
// The repo is public, so this file holds only the exercises and the general
// program - no medical detail about anyone. A person's own logs, settings and
// links to their own videos live in the workout_* tables, readable only by
// them (0017_workouts.sql).
//
// Knee limits written into the exercises: loaded knee bending to about 70
// degrees early on and 90 at most later, no sitting back on the heels, no
// twisting on a bent knee, no heavy isolated knee curls, and hops or jumps
// only after a clinician clears them (`needsJumpClearance`, with a jump-free
// `alternative`).
//
// `demo` is a public demonstration video found on YouTube by searching for
// the exercise; a person's own video (say, from their physio) replaces it.
// `atHome` is what to do instead on a day away from the gym, for exercises
// that need a gym machine, a BOSU, a band or a partner.

import type { Phase, SessionKind } from './schedule'

export interface Localized {
  he: string
  en: string
}

export type ExerciseId =
  | 'bike_warmup' | 'leg_swings' | 'chair_flexion' | 'heel_slide'
  | 'wall_tke' | 'supported_lunge' | 'box_squat' | 'bridge' | 'calf_raise'
  | 'lateral_band_walk' | 'plank' | 'single_leg_stance' | 'side_plank'
  | 'goblet_box_squat' | 'step_down' | 'pallof_press' | 'split_squat'
  | 'sl_rdl' | 'sl_bridge' | 'sl_calf_raise' | 'wall_sit' | 'bike_intervals'
  | 'unstable_stance' | 'pogo_hops' | 'squat_jump_stick' | 'lateral_line_hops'
  | 'lateral_lunge' | 'cod_drill' | 'skater_hop' | 'skater_step'
  | 'sl_hop_stick' | 'perturbation_stance' | 'ski_stance_shifts'
  | 'band_walk_squat' | 'alternating_step_down'

/** The stand-in for an exercise on a day away from the gym. Same dose. */
export interface AtHome {
  name: Localized
  how: Localized
  demo?: string
}

export interface Exercise {
  id: ExerciseId
  name: Localized
  how: Localized
  cues: Localized[]
  /** The knee limit for this exercise, when it has one. */
  limit?: Localized
  /** Done on each leg in turn, left first. */
  perSide: boolean
  /** Hop or jump: only after a clinician clears it. */
  needsJumpClearance: boolean
  /** What to do instead while jumps are not cleared. */
  alternative?: ExerciseId
  /** A public demonstration video. */
  demo?: string
  /** What to do instead away from the gym. */
  atHome?: AtHome
}

const L = (he: string, en: string): Localized => ({ he, en })

const FLEX_70 = L('כיפוף הברך עד 70 מעלות בערך', 'Bend the knee to about 70 degrees')
const FLEX_90 = L('הברך הקדמית לא יורדת מתחת ל-90 מעלות', 'Front knee no deeper than 90 degrees')
const KNEE_OVER_FOOT = L('הברך מעל כף הרגל, לא קורסת פנימה', 'Knee over the foot, not caving in')

const youTube = (videoId: string): string => `https://www.youtube.com/watch?v=${videoId}`

/** Public demonstration videos, picked by title from a YouTube search. */
const DEMOS: Partial<Record<ExerciseId, string>> = {
  leg_swings: youTube('korxBhGzzJE'),
  chair_flexion: youTube('nsfJfTxh6oQ'),
  heel_slide: youTube('EKVZ9TIJc-U'),
  wall_tke: youTube('LiIfnOzsq7g'),
  box_squat: youTube('pZrjas0vhNA'),
  bridge: youTube('CPb8yRUxWBQ'),
  calf_raise: youTube('aZh9tCFh46o'),
  lateral_band_walk: youTube('A12uKYg-Kuo'),
  plank: youTube('gSDNblPRh1U'),
  single_leg_stance: youTube('ljCCfSYAjq0'),
  side_plank: youTube('LPZ7JawCHP4'),
  goblet_box_squat: youTube('1naZfu0lCiw'),
  step_down: youTube('Ig_Qo-GKjRc'),
  pallof_press: youTube('lqPrSGXfL1Q'),
  split_squat: youTube('qW5OGJ62ZjY'),
  sl_rdl: youTube('gz9l8UA_KXs'),
  sl_bridge: youTube('3NXv0Nany-Q'),
  sl_calf_raise: youTube('Ux47hU-ePXs'),
  wall_sit: youTube('JaZNYM3zAP0'),
  unstable_stance: youTube('0Rg4O6F46Uk'),
  pogo_hops: youTube('Odp7J26_47s'),
  squat_jump_stick: youTube('d0p-3x84nj0'),
  lateral_line_hops: youTube('jcm31bmkrbA'),
  lateral_lunge: youTube('4NlJdSzHeUg'),
  skater_hop: youTube('BCPoHelNIEg'),
  skater_step: youTube('ZW1G5aWLqXc'),
  sl_hop_stick: youTube('5g6ijVFSoeI'),
  perturbation_stance: youTube('zjaqlUyfM_E'),
  band_walk_squat: youTube('rPTkrAJ6Fh4'),
  alternating_step_down: youTube('Ig_Qo-GKjRc'),
}

/** What to do away from the gym, for exercises that need its equipment. */
const AT_HOME: Partial<Record<ExerciseId, AtHome>> = {
  bike_warmup: {
    name: L('הליכה מהירה או צעידה במקום', 'Brisk walk or marching in place'),
    how: L('אותו זמן בקצב שמחמם: הליכה מהירה בחוץ, או צעידה במקום עם הרמת ברכיים נוחה.', 'The same time at a warming pace: a brisk walk outside, or marching in place with comfortable knee lifts.'),
  },
  bike_intervals: {
    name: L('הליכה מהירה עם מקטעים מהירים', 'Brisk walk with fast blocks'),
    how: L('10 דקות הליכה, ובהן 4 מקטעים של דקה בהליכה הכי מהירה שנוחה לברך. בלי ריצה.', '10 minutes of walking, including four one-minute blocks at the fastest pace the knee is happy with. No running.'),
  },
  goblet_box_squat: {
    name: L('סקוואט לכיסא עם משקל ביתי', 'Chair squat with a home weight'),
    how: L('מחזיקים מול החזה תיק גב עם ספרים או בקבוק מים גדול, יושבים לאט על כיסא גבוה ועולים.', 'Hold a backpack with books or a large water bottle at the chest, sit slowly onto a high chair and stand.'),
  },
  unstable_stance: {
    name: L('עמידה על כרית מקופלת', 'Stance on a folded pillow'),
    how: L('במקום כרית איזון או בוסו, עומדים על רגל אחת על כרית מקופלת או על שמיכה מגולגלת.', 'Instead of a balance pad or BOSU, stand on one leg on a folded pillow or a rolled blanket.'),
  },
  perturbation_stance: {
    name: L('עמידה על כרית עם הסחת דעת', 'Pillow stance with a distraction'),
    how: L('בלי מישהו שדוחף: עומדים על רגל אחת על כרית מקופלת, וזורקים כדור לקיר או מסובבים את הראש מצד לצד.', 'With no one to push: stand on one leg on a folded pillow and toss a ball at a wall, or turn the head side to side.'),
  },
  wall_tke: {
    name: L('כיווץ ארבע-ראשי על מגבת', 'Quad set over a towel'),
    how: L('בלי גומייה: יושבים עם רגל ישרה ומגבת מגולגלת מתחת לברך, ולוחצים את הברך כלפי מטה 5 שניות.', 'With no band: sit with the leg straight and a rolled towel under the knee, and press the knee down for 5 seconds.'),
  },
  lateral_band_walk: {
    name: L('הליכה צידית בלי גומייה', 'Side steps with no band'),
    how: L('ברכיים מעט כפופות, צעדים איטיים לצד, והאגן נשאר באותו גובה לאורך כל הדרך.', 'Knees slightly bent, slow steps to the side, hips at the same height the whole way.'),
  },
  band_walk_squat: {
    name: L('הליכה צידית בסקוואט בלי גומייה', 'Squat-stance side steps, no band'),
    how: L('יורדים לתנוחת סקוואט רדודה והולכים לאט לצד, בלי להתרומם בין הצעדים.', 'Sink into a shallow squat and step slowly to the side without rising between steps.'),
  },
  pallof_press: {
    name: L('פלאנק עם נגיעה בכתף', 'Plank shoulder taps'),
    how: L('בלי גומייה: בפלאנק על כפות הידיים, נוגעים ביד בכתף הנגדית לסירוגין, בלי שהאגן יתנדנד.', 'With no band: in a plank on the hands, touch each hand to the other shoulder in turn without letting the hips sway.'),
  },
}

function exercise(
  id: ExerciseId,
  name: Localized,
  how: Localized,
  cues: Localized[],
  options: Partial<Pick<Exercise, 'limit' | 'perSide' | 'needsJumpClearance' | 'alternative'>> = {},
): Exercise {
  return { id, name, how, cues, perSide: false, needsJumpClearance: false, demo: DEMOS[id], atHome: AT_HOME[id], ...options }
}

export const EXERCISES: Record<ExerciseId, Exercise> = {
  bike_warmup: exercise('bike_warmup', L('אופניים נייחים', 'Stationary bike'),
    L('קצב נוח, להתחמם עד הזעה קלה. כל שבועיים להוריד את המושב מעט.', 'Easy pace until lightly warm. Lower the seat a little every two weeks.'),
    [L('אפשר במקום זה הליכה מהירה', 'Brisk walking works too')]),
  leg_swings: exercise('leg_swings', L('תנופות רגליים', 'Leg swings'),
    L('נאחזים בקיר ומניפים רגל קדימה-אחורה ומצד לצד.', 'Hold a wall and swing one leg front to back, then side to side.'),
    [L('תנועה רפויה, בלי לכפות טווח', 'Loose movement, no forcing the range')], { perSide: true }),
  chair_flexion: exercise('chair_flexion', L('כיפוף על כיסא עם כרית', 'Seated knee bend with a cushion'),
    L('יושבים על כיסא ומחליקים לאט את הרגל לאחור עד כיפוף עמוק נוח, מחזיקים 5 שניות.', 'Sit on a chair and slowly slide the foot back into a comfortable deep bend, hold 5 seconds.'),
    [L('עד כאב קל לכל היותר', 'Mild discomfort at most')],
    { limit: L('לא יושבים על העקבים ולא מכריחים את הטווח', 'Never sit back on the heels or force the range') }),
  heel_slide: exercise('heel_slide', L('החלקת עקב בשכיבה', 'Heel slide'),
    L('שוכבים על הגב ומושכים את העקב לכיוון הישבן בעזרת מגבת.', 'Lie on your back and draw the heel toward the buttock with a towel.'),
    [L('לאט, בלי קפיצות בסוף הטווח', 'Slow, no bouncing at the end')],
    { limit: L('עד כאב קל לכל היותר', 'Mild discomfort at most') }),
  wall_tke: exercise('wall_tke', L('יישור מלא מול הקיר', 'Terminal knee extension at the wall'),
    L('עומדים מול הקיר עם גומייה מאחורי הברך, ודוחפים את הברך לאחור עד יישור מלא.', 'Stand facing a wall with a band behind the knee and press the knee back to full straightening.'),
    [L('להחזיק שנייה ביישור המלא', 'Hold a second at full straightening')], { perSide: true }),
  supported_lunge: exercise('supported_lunge', L('לאנג׳ עם תמיכת ידיים', 'Supported lunge'),
    L('צעד קצר קדימה עם יד על משענת, יורדים בשליטה ועולים.', 'Short step forward with a hand on a support, lower with control and rise.'),
    [KNEE_OVER_FOOT], { limit: FLEX_90, perSide: true }),
  box_squat: exercise('box_squat', L('סקוואט לספסל', 'Box squat'),
    L('יושבים לאט על ספסל גבוה או כיסא ועולים בלי להיעזר בידיים.', 'Sit slowly onto a high bench or chair and stand without using the hands.'),
    [KNEE_OVER_FOOT, L('המשקל על העקבים', 'Weight on the heels')], { limit: FLEX_70 }),
  bridge: exercise('bridge', L('גשר על שתי רגליים', 'Glute bridge'),
    L('שוכבים על הגב עם ברכיים כפופות ומרימים את האגן עד קו ישר.', 'Lie on your back, knees bent, and lift the hips to a straight line.'),
    [L('לכווץ את העכוז למעלה', 'Squeeze the glutes at the top')]),
  calf_raise: exercise('calf_raise', L('עליית עקבים', 'Calf raise'),
    L('עולים על קצות האצבעות ויורדים לאט.', 'Rise onto the toes and lower slowly.'), [L('ירידה של 2 שניות', 'Two seconds down')]),
  lateral_band_walk: exercise('lateral_band_walk', L('הליכה צידית עם גומייה', 'Lateral band walk'),
    L('גומייה סביב הקרסוליים, ברכיים מעט כפופות, צעדים לצד.', 'Band around the ankles, knees slightly bent, step sideways.'),
    [KNEE_OVER_FOOT, L('הגומייה מתוחה כל הזמן', 'Keep the band taut')]),
  plank: exercise('plank', L('פלאנק', 'Plank'),
    L('על האמות ועל קצות האצבעות, הגוף בקו ישר.', 'On forearms and toes, body in a straight line.'), [L('לא לתת לגב להישפל', 'Do not let the back sag')]),
  single_leg_stance: exercise('single_leg_stance', L('עמידה על רגל אחת', 'Single-leg stance'),
    L('עומדים על רגל אחת עם ברך רכה. כשזה קל, עם עיניים עצומות.', 'Stand on one leg with a soft knee. When easy, close your eyes.'),
    [KNEE_OVER_FOOT], { perSide: true }),
  side_plank: exercise('side_plank', L('פלאנק צידי', 'Side plank'),
    L('על אמה אחת, הגוף בקו ישר מהראש לרגליים.', 'On one forearm, body straight from head to feet.'), [L('האגן לא שוקע', 'Hips do not drop')], { perSide: true }),
  goblet_box_squat: exercise('goblet_box_squat', L('גובלט סקוואט לספסל', 'Goblet squat to a bench'),
    L('משקולת מול החזה, יורדים לספסל גבוה ועולים. אפשר במקום זה לחיצת רגליים בטווח קצר.', 'Weight held at the chest, lower to a high bench and stand. A short-range leg press works instead.'),
    [KNEE_OVER_FOOT], { limit: FLEX_70 }),
  step_down: exercise('step_down', L('ירידה ממדרגה', 'Step-down'),
    L('עומדים על מדרגה ומורידים את הרגל השנייה לאט לרצפה, 3 שניות.', 'Stand on a step and lower the other foot to the floor slowly, 3 seconds.'),
    [KNEE_OVER_FOOT], { perSide: true }),
  pallof_press: exercise('pallof_press', L('פאלוף פרס', 'Pallof press'),
    L('גומייה מהצד בגובה החזה, דוחפים קדימה בלי לתת לגוף להסתובב.', 'Band from the side at chest height, press forward without letting the body rotate.'),
    [L('אגן וכתפיים ישרים קדימה', 'Hips and shoulders face forward')], { perSide: true }),
  split_squat: exercise('split_squat', L('ספליט סקוואט', 'Split squat'),
    L('עמידת צעד, יורדים ישר למטה ועולים. בלי לשים את הרגל האחורית על ספסל.', 'Staggered stance, lower straight down and rise. Back foot stays on the floor.'),
    [KNEE_OVER_FOOT], { limit: FLEX_90, perSide: true }),
  sl_rdl: exercise('sl_rdl', L('דדליפט רומני על רגל אחת', 'Single-leg Romanian deadlift'),
    L('מתכופפים קדימה מהאגן על רגל אחת, הגב ישר, וחוזרים.', 'Hinge forward at the hips on one leg, back straight, and return.'),
    [L('הברך העומדת רכה ולא נעולה', 'Standing knee soft, not locked')], { perSide: true }),
  sl_bridge: exercise('sl_bridge', L('גשר על רגל אחת', 'Single-leg bridge'),
    L('כמו גשר רגיל, עם רגל אחת באוויר.', 'Like a glute bridge, with one leg in the air.'), [L('האגן נשאר ישר', 'Keep the hips level')], { perSide: true }),
  sl_calf_raise: exercise('sl_calf_raise', L('עליית עקבים על רגל אחת', 'Single-leg calf raise'),
    L('עולים על קצות האצבעות של רגל אחת ויורדים לאט.', 'Rise onto the toes of one foot and lower slowly.'), [L('יד על הקיר לאיזון', 'Hand on the wall for balance')], { perSide: true }),
  wall_sit: exercise('wall_sit', L('ישיבה על הקיר', 'Wall sit'),
    L('גב לקיר, מחליקים למטה לזווית רדודה ומחזיקים.', 'Back to the wall, slide down to a shallow angle and hold.'),
    [KNEE_OVER_FOOT], { limit: L('זווית רדודה, כ-60 מעלות', 'Shallow angle, about 60 degrees') }),
  bike_intervals: exercise('bike_intervals', L('אופניים עם מקטעים מהירים', 'Bike intervals'),
    L('10 דקות, ובהן 4 מקטעים של דקה מהירה.', '10 minutes including four fast one-minute blocks.'), [L('בין המקטעים קצב נוח', 'Easy pace in between')]),
  unstable_stance: exercise('unstable_stance', L('עמידה על משטח לא יציב', 'Unstable single-leg stance'),
    L('עמידה על רגל אחת על כרית או בוסו. בהמשך, תוך כדי זריקת כדור לקיר.', 'Stand on one leg on a cushion or BOSU. Later, while tossing a ball at a wall.'),
    [KNEE_OVER_FOOT], { perSide: true }),
  pogo_hops: exercise('pogo_hops', L('קפיצות קלות במקום', 'Pogo hops'),
    L('קפיצות קטנות וקצביות על שתי רגליים.', 'Small rhythmic hops on both feet.'), [L('נחיתה רכה על כריות כף הרגל', 'Land softly on the balls of the feet')],
    { needsJumpClearance: true, alternative: 'calf_raise' }),
  squat_jump_stick: exercise('squat_jump_stick', L('קפיצת סקוואט עם עצירה', 'Squat jump and stick'),
    L('קפיצה למעלה ונחיתה רכה שנעצרת במקום.', 'Jump up and land softly, holding still.'), [L('נחיתה שקטה', 'Quiet landing'), KNEE_OVER_FOOT],
    { needsJumpClearance: true, alternative: 'box_squat', limit: FLEX_70 }),
  lateral_line_hops: exercise('lateral_line_hops', L('קפיצות צד מעל קו', 'Lateral line hops'),
    L('קפיצות קטנות מצד לצד מעל קו, שתי רגליים יחד.', 'Small side-to-side hops over a line, feet together.'), [KNEE_OVER_FOOT],
    { needsJumpClearance: true, alternative: 'lateral_band_walk' }),
  lateral_lunge: exercise('lateral_lunge', L('לאנג׳ צידי', 'Lateral lunge'),
    L('צעד רחב לצד, יורדים על הרגל שצעדה וחוזרים.', 'Wide step to the side, sit into the stepping leg and return.'), [KNEE_OVER_FOOT],
    { limit: FLEX_90, perSide: true }),
  cod_drill: exercise('cod_drill', L('תרגיל שינוי כיוון', 'Change-of-direction drill'),
    L('כמה צעדים, עצירה ושינוי כיוון. מתחילים בקצב הליכה.', 'A few steps, stop and change direction. Start at walking pace.'),
    [L('להגביר מהירות רק בלי תחושת בריחה', 'Speed up only if the knee feels stable')],
    { limit: L('בלי סיבוב על ברך כפופה', 'No twisting on a bent knee'), perSide: true }),
  skater_hop: exercise('skater_hop', L('קפיצת מחליקן', 'Skater hop'),
    L('קפיצה קטנה מצד לצד, נחיתה על רגל אחת.', 'Small hop side to side, landing on one leg.'), [KNEE_OVER_FOOT],
    { needsJumpClearance: true, alternative: 'skater_step' }),
  skater_step: exercise('skater_step', L('צעד מחליקן', 'Skater step'),
    L('צעד רחב לצד ועמידה על רגל אחת, בלי קפיצה.', 'Wide step to the side onto one leg, no hop.'), [KNEE_OVER_FOOT]),
  sl_hop_stick: exercise('sl_hop_stick', L('ניתור על רגל אחת ועצירה', 'Single-leg hop and stick'),
    L('ניתור קטן קדימה על רגל אחת ונחיתה יציבה.', 'Small hop forward on one leg and a stable landing.'),
    [L('רק אם אין נפיחות', 'Only with no swelling')],
    { needsJumpClearance: true, alternative: 'step_down', perSide: true }),
  perturbation_stance: exercise('perturbation_stance', L('שיווי משקל עם הפרעות', 'Perturbation balance'),
    L('עמידה על רגל אחת על משטח לא יציב, ומישהו דוחף קלות מכיוונים שונים.', 'Stand on one leg on an unstable surface while someone gives light pushes from different directions.'),
    [L('דחיפות קלות בלבד', 'Light pushes only')], { perSide: true }),
  ski_stance_shifts: exercise('ski_stance_shifts', L('תנוחת סקי עם העברות משקל', 'Ski stance weight shifts'),
    L('עומדים ברוחב האגן עם ברכיים כפופות קלות, כמו על המגלשיים, והידיים קדימה כאילו מחזיקים מקלות. מעבירים לאט את רוב המשקל לרגל אחת, מחזיקים שנייה, ועוברים לשנייה.', 'Stand hip-width with the knees slightly bent, as on skis, hands forward as if holding poles. Slowly move most of the weight onto one leg, hold a second, then shift to the other.'),
    [L('לא לשבת לאחור', 'Do not sit back')], { limit: FLEX_70 }),
  band_walk_squat: exercise('band_walk_squat', L('הליכה צידית בתנוחת סקוואט', 'Squat-stance band walk'),
    L('גומייה סביב הקרסוליים, הולכים לצד בתנוחת סקוואט.', 'Band around the ankles, walk sideways in a squat stance.'), [KNEE_OVER_FOOT], { limit: FLEX_70 }),
  alternating_step_down: exercise('alternating_step_down', L('ירידות ממדרגה לסירוגין', 'Alternating step-downs'),
    L('עומדים על מדרגה, מורידים לאט רגל אחת עד שהעקב נוגע ברצפה וחוזרים למעלה, ואז מחליפים רגל.', 'Stand on a step, slowly lower one foot until the heel touches the floor and come back up, then switch legs.'), [KNEE_OVER_FOOT]),
}

/** One exercise inside a session. `dose` is sets × reps or time, as written in the plan. */
export interface Prescription {
  exercise: ExerciseId
  dose: Localized
  /** Part of the power block that opens A and B in phases 3 and 4. */
  power?: true
}

export interface SessionPlan {
  /** What fills the session after the shared warm-up and flexion work. */
  main: Prescription[]
  note?: Localized
}

const P = (exercise: ExerciseId, he: string, en: string): Prescription => ({ exercise, dose: L(he, en) })

/** Every session starts with these: 8 minutes of warm-up, 5 of flexion work. */
export const WARM_UP: Prescription[] = [
  P('bike_warmup', '6 דק׳', '6 min'),
  P('leg_swings', '10 לכל כיוון', '10 each way'),
]

export const FLEXION: Prescription[] = [
  P('chair_flexion', '2 × 10, החזקה 5 שנ׳', '2 × 10, 5 s hold'),
  P('heel_slide', '2 × 15', '2 × 15'),
]

const phase1Strength: SessionPlan = {
  main: [
    P('wall_tke', '3 × 15', '3 × 15'),
    P('supported_lunge', '3 × 8 לכל רגל', '3 × 8 each leg'),
    P('box_squat', '3 × 10', '3 × 10'),
    P('bridge', '3 × 12', '3 × 12'),
    P('calf_raise', '3 × 15', '3 × 15'),
    P('lateral_band_walk', '3 × 10 צעדים לכל צד', '3 × 10 steps each way'),
    P('plank', '3 × 30 שנ׳', '3 × 30 s'),
  ],
  note: L('במעגל: מתרגיל לתרגיל, 2 עד 3 סבבים.', 'As a circuit: exercise to exercise, 2 to 3 rounds.'),
}

const balanceSession = (balance: Prescription): SessionPlan => ({
  main: [
    balance,
    P('wall_tke', '3 × 15', '3 × 15'),
    P('supported_lunge', '3 × 8 לכל רגל', '3 × 8 each leg'),
    P('side_plank', '3 × 30 שנ׳ לכל צד', '3 × 30 s each side'),
    P('pallof_press', '3 × 10 לכל צד', '3 × 10 each side'),
  ],
})

const phase2A: Prescription[] = [
  P('goblet_box_squat', '3 × 10', '3 × 10'),
  P('step_down', '3 × 10 לכל רגל', '3 × 10 each leg'),
  P('pallof_press', '3 × 10 לכל צד', '3 × 10 each side'),
]

const phase2B: Prescription[] = [
  P('split_squat', '3 × 8 לכל רגל', '3 × 8 each leg'),
  P('sl_rdl', '3 × 8 לכל רגל', '3 × 8 each leg'),
  P('sl_bridge', '3 × 10 לכל רגל', '3 × 10 each leg'),
  P('sl_calf_raise', '3 × 15 לכל רגל', '3 × 15 each leg'),
]

const enduranceC: SessionPlan = {
  main: [
    P('wall_sit', '3 × 45–60 שנ׳', '3 × 45–60 s'),
    P('bike_intervals', '10 דק׳', '10 min'),
  ],
}

/** The power work that opens A and B in phases 3 and 4. Pick two or three. */
export const POWER: Prescription[] = [
  P('pogo_hops', '3 × 20', '3 × 20'),
  P('squat_jump_stick', '3 × 6', '3 × 6'),
  P('lateral_line_hops', '3 × 20 שנ׳', '3 × 20 s'),
  P('lateral_lunge', '3 × 8 לכל צד', '3 × 8 each side'),
  P('cod_drill', '3 × 6 לכל צד', '3 × 6 each side'),
  P('skater_hop', '3 × 10', '3 × 10'),
  P('sl_hop_stick', '3 × 5 לכל רגל', '3 × 5 each leg'),
].map((p) => ({ ...p, power: true as const }))

const heavierNote = L('6 עד 8 חזרות במשקל כבד יותר, עדיין עד 90 מעלות לכל היותר.', '6 to 8 reps with more weight, still 90 degrees at most.')

const skiCircuit: SessionPlan = {
  main: [
    P('ski_stance_shifts', '45 שנ׳', '45 s'),
    P('skater_hop', '30 שנ׳', '30 s'),
    P('band_walk_squat', '45 שנ׳', '45 s'),
    P('alternating_step_down', '30 שנ׳', '30 s'),
  ],
  note: L('מנוחה של 90 שנ׳ בסוף כל סבב, 3 עד 4 סבבים.', 'Rest 90 s after each round, 3 to 4 rounds.'),
}

type PhaseSessions = Partial<Record<SessionKind, SessionPlan>>

export const PROGRAM: Record<Phase, PhaseSessions> = {
  1: {
    A: phase1Strength,
    B: phase1Strength,
    C: phase1Strength,
    D: balanceSession(P('single_leg_stance', '3 × 30 שנ׳ לכל רגל', '3 × 30 s each leg')),
  },
  2: {
    A: { main: phase2A, note: L('8 עד 12 חזרות טובות בכל סט.', '8 to 12 good reps per set.') },
    B: { main: phase2B, note: L('8 עד 12 חזרות טובות בכל סט.', '8 to 12 good reps per set.') },
    C: enduranceC,
    D: balanceSession(P('unstable_stance', '3 × 45 שנ׳ לכל רגל', '3 × 45 s each leg')),
  },
  3: {
    A: { main: [...POWER, ...phase2A], note: heavierNote },
    B: { main: [...POWER, ...phase2B], note: heavierNote },
    C: enduranceC,
    D: balanceSession(P('perturbation_stance', '4 × 30 שנ׳ לכל רגל', '4 × 30 s each leg')),
  },
  4: {
    A: { main: [...POWER, ...phase2A], note: heavierNote },
    B: { main: [...POWER, ...phase2B], note: heavierNote },
    C: skiCircuit,
    D: balanceSession(P('perturbation_stance', '4 × 30 שנ׳ לכל רגל', '4 × 30 s each leg')),
  },
  5: {
    A: { main: phase2A, note: L('2 סטים במשקל בינוני, בלי קפיצות.', '2 sets at a moderate weight, no jumps.') },
    B: { main: phase2B, note: L('2 סטים במשקל בינוני, בלי קפיצות.', '2 sets at a moderate weight, no jumps.') },
  },
}

/** Without clearance for jumps, phases 3 and 4 keep only these from the power list. */
const JUMP_FREE_POWER: ExerciseId[] = ['lateral_lunge', 'cod_drill']

/**
 * The session as it should be done today. Without clearance for jumps, the
 * power list shrinks to the jump-free drills (done at walking pace), and any
 * other jump is swapped for its alternative.
 */
export function sessionPlan(phase: Phase, kind: SessionKind, jumpsCleared: boolean): SessionPlan | null {
  const plan = PROGRAM[phase][kind]
  if (!plan) return null
  if (jumpsCleared) return plan

  const main = plan.main
    .filter((p) => !p.power || JUMP_FREE_POWER.includes(p.exercise))
    .map((p) => {
      const exercise = EXERCISES[p.exercise]
      return exercise.needsJumpClearance && exercise.alternative ? { ...p, exercise: exercise.alternative } : p
    })
  return { ...plan, main }
}

/** What has to be true before moving on from each phase. The person ticks them. */
export interface GateItem {
  text: Localized
  /** Only asked once jumps are cleared. */
  needsJumpClearance?: boolean
}

export const GATES: Record<Exclude<Phase, 5>, GateItem[]> = {
  1: [
    { text: L('אין נפיחות אחרי האימונים', 'No swelling after workouts') },
    { text: L('עמידה על רגל שמאל 30 שניות', 'Stand on the left leg for 30 seconds') },
  ],
  2: [
    { text: L('10 סקוואטים על רגל אחת לספסל בלי שהברך קורסת פנימה', '10 single-leg squats to a bench without the knee caving in') },
    { text: L('אין נפיחות למחרת', 'No swelling the next day') },
  ],
  3: [
    { text: L('אין כאב, נפיחות או בריחה של הברך', 'No pain, swelling or giving way') },
    { text: L('ניתורים ונחיתות בלי כאב', 'Hops and landings without pain'), needsJumpClearance: true },
    { text: L('ניתור על שמאל לפחות 80% מימין', 'Left-leg hop at least 80% of the right'), needsJumpClearance: true },
  ],
  4: [
    { text: L('ביקור אצל אורתופד: אישור לגלוש ובחירת סד', 'Orthopedic visit: cleared to ski and a brace chosen') },
    { text: L('אין אף אירוע של ברך שבורחת בחודש האחרון', 'No giving-way episode in the last month') },
    { text: L('אין נפיחות אחרי אימוני שלבים 3 ו-4', 'No swelling after phase 3 and 4 sessions') },
    { text: L('יישור מלא, וכיפוף שלא ירד מאז ההתחלה', 'Full straightening, and bending no worse than at the start') },
    { text: L('כוח הארבע-ראשי בשמאל לפחות 90% מימין', 'Left quadriceps strength at least 90% of the right') },
    { text: L('ארבעה מבחני ניתור על רגל אחת, כל אחד לפחות 90% מימין', 'Four single-leg hop tests, each at least 90% of the right'), needsJumpClearance: true },
    { text: L('החזקה בתנוחת סקי 2 דקות, ו-4 סבבי מעגל בלי כאב', 'Two-minute ski-stance hold and four circuit rounds without knee pain') },
  ],
}

/** The gate items that apply now, given whether jumps are cleared. */
export function gateItems(phase: Phase, jumpsCleared: boolean): GateItem[] {
  if (phase === 5) return []
  return GATES[phase].filter((item) => jumpsCleared || !item.needsJumpClearance)
}

/** True when every applicable gate item has been ticked. */
export function canAdvance(phase: Phase, jumpsCleared: boolean, ticked: readonly boolean[]): boolean {
  const items = gateItems(phase, jumpsCleared)
  return phase < 5 && items.length > 0 && items.every((_, i) => ticked[i] === true)
}
