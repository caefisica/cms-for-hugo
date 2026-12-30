import { ImageBroken } from "@phosphor-icons/react";
import { useId, useMemo, useState } from "react";
import { FieldInput } from "./FieldInput";
import type { frontMatter } from "./frontMatter";
import { ui } from "./interfaceText";
import { readTags, shareDraft } from "./sharing";
import type { LivePage } from "./sitePageQuery";
import styles from "./SharingCard.module.css";

/** Search engines cut a longer text, so its end goes unread. */
const TITLE_ROOM = 60;
const DESCRIPTION_ROOM = 160;

interface Props {
	source: string;
	meta: NonNullable<ReturnType<typeof frontMatter>>;
	/** The page on the site, or another of its kind. Null when the site has neither. */
	live: LivePage | null;
	loading: boolean;
	busy: boolean;
	onChange(source: string): void;
}

function decoded(part: string) {
	try {
		return decodeURIComponent(part);
	} catch {
		return part;
	}
}

function readableAddress(address: string) {
	const { host, pathname } = new URL(address);
	return [host, ...pathname.split("/").filter(Boolean).map(decoded)].join(" › ");
}

export function SharingCard({ source, meta, live, loading, busy, onChange }: Props) {
	const heading = useId();
	const tags = useMemo(() => live && readTags(live), [live]);
	const share = useMemo(() => shareDraft(source, live, tags), [source, live, tags]);
	const field = meta.fields.get("description");
	const length = typeof field?.value === "string" ? field.value.trim().length : 0;

	return (
		<section className={styles.sharing} aria-labelledby={heading}>
			<h3 id={heading} className={styles.heading}>
				{ui.sharing.heading}
			</h3>

			<div className={styles.card} aria-busy={loading}>
				{share.image && <ShareImage key={share.image} src={share.image} />}
				<div className={styles.text}>
					{share.address && <small className={styles.address}>{readableAddress(share.address)}</small>}
					<strong className={styles.title}>{share.title || ui.sharing.noTitle}</strong>
					<p className={styles.description}>{share.description || (loading ? "" : ui.sharing.noDescription)}</p>
				</div>
			</div>

			{share.title.length > TITLE_ROOM && <p className={styles.note}>{ui.sharing.longTitle(TITLE_ROOM)}</p>}
			{share.fromSite && <p className={styles.note}>{ui.sharing.fromSite}</p>}

			<div>
				<FieldInput
					name="description"
					field={field}
					model={{ type: "long", suggestions: [] }}
					busy={busy}
					onChange={(value, type) => onChange(meta.set("description", value, type))}
				/>
				{length > 0 && (
					<small className={styles.count} data-long={length > DESCRIPTION_ROOM || undefined}>
						{length > DESCRIPTION_ROOM
							? ui.sharing.longDescription(length, DESCRIPTION_ROOM)
							: ui.sharing.length(length, DESCRIPTION_ROOM)}
					</small>
				)}
			</div>
		</section>
	);
}

/** The site's theme makes this address, and it can be wrong without anyone noticing. */
function ShareImage({ src }: { src: string }) {
	const [broken, setBroken] = useState(false);

	if (broken) {
		return (
			<p className={styles.broken}>
				<ImageBroken size={20} />
				{ui.sharing.brokenImage}
			</p>
		);
	}
	return (
		<img
			className={styles.image}
			src={src}
			alt={ui.sharing.image}
			title={ui.sharing.imageNow}
			referrerPolicy="no-referrer"
			onError={() => setBroken(true)}
		/>
	);
}
