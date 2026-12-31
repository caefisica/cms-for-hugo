import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import type { Page } from "./client";
import { compareVersions, isEmpty, type Part, type Version } from "./compareVersions";
import { fieldLabel } from "./fieldNames";
import type { FieldValue } from "./frontMatter";
import { ui } from "./interfaceText";
import { revisionQuery } from "./queries";
import styles from "./Changes.module.css";

const TAGS = { same: "span", added: "ins", removed: "del" } as const;

function Parts({ parts }: { parts: Part[] }) {
	return parts.map(({ kind, text }, index) => {
		const Tag = TAGS[kind];
		return <Tag key={index}>{text}</Tag>;
	});
}

function shown(value: FieldValue | null) {
	if (typeof value === "boolean") return value ? ui.changes.yes : ui.changes.no;
	return Array.isArray(value) ? value.join(", ") : String(value ?? "");
}

/** What differs between two versions of a page: its fields, its text and its files. */
export function Changes({ before, after }: { before: Version; after: Version }) {
	const changes = useMemo(() => compareVersions(before, after), [before, after]);
	if (isEmpty(changes)) return <p className={styles.none}>{ui.changes.none}</p>;

	return (
		<dl className={styles.changes}>
			{changes.fields.map(({ name, before, after }) => (
				<div key={name} className={styles.change}>
					<dt className={styles.name}>{fieldLabel(name)}</dt>
					<dd className={styles.value}>
						{shown(before) && <del>{shown(before)}</del>} {shown(after) && <ins>{shown(after)}</ins>}
					</dd>
				</div>
			))}
			{changes.text.length > 0 && (
				<div className={styles.change}>
					<dt className={styles.name}>{ui.changes.text}</dt>
					{changes.text.map((parts, index) => (
						<dd key={index} className={styles.value}>
							<Parts parts={parts} />
						</dd>
					))}
				</div>
			)}
			{changes.files.length > 0 && (
				<div className={styles.change}>
					<dt className={styles.name}>{ui.changes.files}</dt>
					{changes.files.map(({ filename, kind }) => (
						<dd key={filename} className={styles.value}>
							{ui.changes.file[kind](filename)}
						</dd>
					))}
				</div>
			)}
			{changes.other.length > 0 && (
				<div className={styles.change}>
					<dt className={styles.name}>{ui.changes.other}</dt>
					<dd className={styles.code}>
						<Parts parts={changes.other} />
					</dd>
				</div>
			)}
		</dl>
	);
}

interface UnpublishedProps {
	page: Pick<Page, "id" | "live" | "draft">;
	/** Text that is not saved yet. The saved draft otherwise. */
	after?: Version;
}

/** What publishing this page would change on the site. */
export function UnpublishedChanges({ page, after }: UnpublishedProps) {
	const live = useQuery({ ...revisionQuery(page.id, page.live ?? ""), enabled: !!page.live });
	const saved = useQuery({ ...revisionQuery(page.id, page.draft), enabled: !!page.live && !after });
	const draft = after ?? saved.data;
	const error = live.error ?? saved.error;

	if (!page.live) return <p className={styles.none}>{ui.changes.newPage}</p>;
	if (error) return <p role="alert">{error.message}</p>;
	if (!live.data || !draft) return <p className={styles.none}>{ui.changes.loading}</p>;
	return <Changes before={live.data} after={draft} />;
}
