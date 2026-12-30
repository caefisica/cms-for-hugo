/** The language of the interface, so that dates do not mix with the browser's. */
const LOCALE = "en-GB";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const relative = new Intl.RelativeTimeFormat(LOCALE, { numeric: "auto", style: "short" });
const full = new Intl.DateTimeFormat(LOCALE, { dateStyle: "medium", timeStyle: "short" });
const day = new Intl.DateTimeFormat(LOCALE, { day: "numeric", month: "short" });
const dayAndYear = new Intl.DateTimeFormat(LOCALE, { dateStyle: "medium" });

export function fullTime(date: Date | number | string) {
	return full.format(new Date(date));
}

function ago(date: Date) {
	const now = new Date();
	const past = now.getTime() - date.getTime();
	if (past < MINUTE) return "just now";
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
