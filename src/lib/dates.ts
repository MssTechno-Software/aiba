/*
 * Date helpers shared by the projects table, project details and documents.
 *
 * The backend stores calendar dates as "YYYY-MM-DD" (StartDate, EndDate,
 * last_modified). `new Date("2026-12-14")` reads such a value as midnight UTC,
 * which shows the previous day in time zones west of UTC, so date-only values
 * are parsed as local calendar dates here.
 */

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

const displayFormat = new Intl.DateTimeFormat("en-US", {
	month: "short",
	day: "numeric",
	year: "numeric",
});

export function parseDate(value: string | null | undefined): Date | null {
	if (!value) return null;
	const match = DATE_ONLY.exec(value.trim());
	const date = match
		? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
		: new Date(value);
	return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * "Dec 16, 2026". Returns `fallback` (a dash by default) for a missing or
 * unreadable value: a missing date is never replaced with today's date.
 */
export function formatDate(value: string | null | undefined, fallback = "—"): string {
	const date = parseDate(value);
	return date ? displayFormat.format(date) : fallback;
}

/** Today's local calendar date as "YYYY-MM-DD" (the format the backend stores). */
export function todayIsoDate(): string {
	const now = new Date();
	const pad = (n: number) => String(n).padStart(2, "0");
	return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** Sorts date-only strings; missing dates sort last. */
export function compareDates(a?: string | null, b?: string | null): number {
	const da = parseDate(a)?.getTime();
	const db = parseDate(b)?.getTime();
	if (da === undefined && db === undefined) return 0;
	if (da === undefined) return 1;
	if (db === undefined) return -1;
	return da - db;
}
