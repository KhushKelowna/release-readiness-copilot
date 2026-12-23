/** ISO weeks and calendar quarters, all in UTC. */

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;

export interface IsoWeek {
  year: number;
  week: number;
}

/** Monday 00:00 UTC of ISO week 1 of `year` (the week that holds 4 January). */
function firstMonday(year: number): number {
  const jan4 = Date.UTC(year, 0, 4);
  const mondayOffset = (new Date(jan4).getUTCDay() + 6) % 7;
  return jan4 - mondayOffset * DAY_MS;
}

function weeksInYear(year: number): number {
  // 28 December is always in the last ISO week of its year.
  return isoWeekOf(new Date(Date.UTC(year, 11, 28))).week;
}

function isoWeekOf(date: Date): IsoWeek {
  const day = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  const weekday = (new Date(day).getUTCDay() + 6) % 7;
  const thursday = new Date(day + (3 - weekday) * DAY_MS);
  const year = thursday.getUTCFullYear();
  const week = Math.floor((thursday.getTime() - firstMonday(year)) / WEEK_MS) + 1;
  return { year, week };
}

function format({ year, week }: IsoWeek): string {
  return `${year}-W${String(week).padStart(2, "0")}`;
}

/** The ISO week a moment falls in, such as `2026-W51`. */
export function weekOf(date: Date): string {
  return format(isoWeekOf(date));
}

/** Parses `YYYY-Www`. Returns null for text that is not an existing ISO week. */
export function parseWeek(text: string): IsoWeek | null {
  const match = /^(\d{4})-W(\d{2})$/.exec(text);
  if (!match) return null;
  const year = Number(match[1]);
  const week = Number(match[2]);
  if (week < 1 || week > weeksInYear(year)) return null;
  return { year, week };
}

function mustParseWeek(text: string): IsoWeek {
  const parsed = parseWeek(text);
  if (!parsed) throw new Error(`"${text}" is not an ISO week (YYYY-Www)`);
  return parsed;
}

/** Monday 00:00 UTC that starts the week. */
export function weekStart(text: string): Date {
  const { year, week } = mustParseWeek(text);
  return new Date(firstMonday(year) + (week - 1) * WEEK_MS);
}

/** Monday 00:00 UTC that starts the next week (exclusive end). */
export function weekEnd(text: string): Date {
  return new Date(weekStart(text).getTime() + WEEK_MS);
}

/** Every week from `first` to `last`, both included. Empty when `last` comes first. */
export function weeksBetween(first: string, last: string): string[] {
  const weeks: string[] = [];
  const end = weekStart(last).getTime();
  for (let t = weekStart(first).getTime(); t <= end; t += WEEK_MS) {
    weeks.push(weekOf(new Date(t)));
  }
  return weeks;
}

export interface Quarter {
  start: Date;
  /** Exclusive: the first moment of the next quarter. */
  end: Date;
}

/** Parses `YYYY-Qn` into its calendar months. Returns null for anything else. */
export function parseQuarter(text: string): Quarter | null {
  const match = /^(\d{4})-Q([1-4])$/.exec(text);
  if (!match) return null;
  const year = Number(match[1]);
  const firstMonth = (Number(match[2]) - 1) * 3;
  return { start: new Date(Date.UTC(year, firstMonth, 1)), end: new Date(Date.UTC(year, firstMonth + 3, 1)) };
}

/** Share of the quarter that has passed at `now`, from 0 to 1 (REQ-OKR-005). */
export function quarterElapsed(quarter: string, now: Date): number {
  const q = parseQuarter(quarter);
  if (!q) throw new Error(`"${quarter}" is not a quarter (YYYY-Qn)`);
  const share = (now.getTime() - q.start.getTime()) / (q.end.getTime() - q.start.getTime());
  return Math.min(1, Math.max(0, share));
}
