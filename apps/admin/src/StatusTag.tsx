import {
	ArrowUUpLeft,
	CheckCircle,
	CircleDashed,
	CircleHalf,
	CircleNotch,
	ClockCounterClockwise,
	EyeSlash,
	GitDiff,
	Question,
	Warning,
	type Icon,
} from "@phosphor-icons/react";
import type { PageStatus } from "./client";
import { ui } from "./interfaceText";
import styles from "./StatusTag.module.css";

interface Look {
	Icon: Icon;
	tone: "good" | "active" | "warn" | "danger" | "quiet";
}

/** Each status has its own shape, so nobody has to tell them apart by colour. */
const pageLooks: Record<PageStatus, Look> = {
	Published: { Icon: CheckCircle, tone: "good" },
	Draft: { Icon: CircleDashed, tone: "warn" },
	Changes: { Icon: CircleHalf, tone: "active" },
	Hidden: { Icon: EyeSlash, tone: "quiet" },
	"Check source": { Icon: Warning, tone: "danger" },
	"Review Git changes": { Icon: GitDiff, tone: "danger" },
};

const buildLooks = {
	building: { Icon: CircleNotch, tone: "active" },
	good: { Icon: CheckCircle, tone: "good" },
	failed: { Icon: Warning, tone: "danger" },
	outdated: { Icon: ClockCounterClockwise, tone: "warn" },
	undone: { Icon: ArrowUUpLeft, tone: "quiet" },
	unknown: { Icon: Question, tone: "quiet" },
} satisfies Record<string, Look>;

function Tag({ look: { Icon, tone }, children }: { look: Look; children: string }) {
	return (
		<span className={styles.tag} data-tone={tone}>
			<Icon size={16} weight="bold" aria-hidden />
			{children}
		</span>
	);
}

export function StatusTag({ status }: { status: PageStatus }) {
	return <Tag look={pageLooks[status]}>{ui.status[status]}</Tag>;
}

/** How far a build of the site has come. */
export function BuildTag({ state, children }: { state: keyof typeof buildLooks; children: string }) {
	return <Tag look={buildLooks[state]}>{children}</Tag>;
}
