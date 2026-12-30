import { locale, ui } from "./interfaceText";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const relative = new Intl.RelativeTimeFormat(locale, { numeric: "auto", style: "short" });
const full = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });
const day = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" });
const dayAndYear = new Intl.DateTimeFormat(locale, { dateStyle: "medium" });

export function fullTime(date: Date | number | string) {
	return full.format(new Date(date));
}

function ago(date: Date) {
	const now = new Date();
	const past = now.getTime() - date.getTime();
	if (past < MINUTE) return ui.time.now;
	if (past < HOUR) return relative.format(-Math.floor(past / MINUTE), "minute");
	if (past < DAY) return relative.format(-Math.floor(past / HOUR), "hour");
	if (past < 7 * DAY) return relative.format(-Math.floor(past / DAY), "day");
	return (date.getFullYear() === now.getFullYear() ? day : dayAndYear).format(date);
}

export function Ago({ date }: { date: number | string }) {
	const value = new Date(date);
	return (
		<time dateTime={value.toISOString()} title={fullTime(value)}>
			{ago(value)}
		</time>
	);
}
