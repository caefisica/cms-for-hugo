import { useNavigate } from "@tanstack/react-router";
import { Eye, FileText, Files, House, Images, PaperPlaneTilt, Plus, Users } from "@phosphor-icons/react";
import { useEffect, type RefObject } from "react";
import { title } from "./client";
import { plain, searchPages } from "./listSearch";
import { Picker, type Choice } from "./Picker";
import { useWorkspace } from "./workspaceContext";
import { ui } from "./interfaceText";

const MAX_PAGES = 12;

const views = [
	{ label: ui.views.dashboard, to: "/", Icon: House },
	{ label: ui.views.allPages, to: "/pages", Icon: Files },
	{ label: ui.views.staging, to: "/staging", Icon: Eye },
	{ label: ui.views.publications, to: "/publications", Icon: PaperPlaneTilt },
	{ label: ui.views.media, to: "/media", Icon: Images },
	{ label: ui.views.team, to: "/team", Icon: Users },
] as const;

/** Opens any page or view from the keyboard. */
export function Finder({ dialog }: { dialog: RefObject<HTMLDialogElement | null> }) {
	const { library, busy, startPage } = useWorkspace();
	const navigate = useNavigate();

	useEffect(() => {
		function shortcut(event: KeyboardEvent) {
			if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "k") return;
			if (document.querySelector("dialog[open]")) return;
			event.preventDefault();
			dialog.current?.showModal();
		}
		window.addEventListener("keydown", shortcut);
		return () => window.removeEventListener("keydown", shortcut);
	}, [dialog]);

	function choices(query: string): Choice[] {
		if (busy) return [];
		const actions: Choice[] = [
			{ key: "new", label: ui.shell.newPage, detail: ui.finder.action, Icon: Plus, choose: startPage },
			...views.map(({ label, to, Icon }) => ({
				key: to,
				label,
				detail: ui.finder.view,
				Icon,
				choose: () => void navigate({ to }),
			})),
		];
		const pages = searchPages(library?.pages ?? [], query, MAX_PAGES).map((page) => ({
			key: page.id,
			label: title(page),
			detail: page.path.slice("content/".length),
			Icon: FileText,
			choose: () => void navigate({ to: "/pages/$id", params: { id: page.id } }),
		}));
		return [...actions.filter(({ label }) => plain(label).includes(plain(query.trim()))), ...pages];
	}

	return (
		<Picker
			dialog={dialog}
			label={ui.finder.label}
			input={ui.finder.input}
			placeholder={ui.finder.placeholder}
			choices={choices}
			nothing={ui.finder.nothing}
		/>
	);
}
