import { useState, useEffect } from "react";
import { Button } from "./Button";
import { request } from "./client";
import { Credit } from "./Credit";
import { ViewHeader } from "./ViewHeader";
import { ui } from "./interfaceText";
import styles from "./Team.module.css";

interface Membership {
	member: string;
	members: { id: string; name: string; devices: number }[];
}

export function Team() {
	return (
		<>
			<ViewHeader title={ui.views.team} />
			<Members />
		</>
	);
}

function Members() {
	const [team, setTeam] = useState<Membership>();
	const [error, setError] = useState("");
	const [code, setCode] = useState("");
	const [name, setName] = useState("");
	const [busy, setBusy] = useState(false);

	async function refresh() {
		setTeam(await request<Membership>("team"));
	}
	useEffect(() => {
		refresh().catch((cause) => setError(cause instanceof Error ? cause.message : ui.requestFailed));
	}, []);

	async function change(action: string, id?: string) {
		setError("");
		setCode("");
		setBusy(true);
		try {
			const result = await request<string | boolean>("team", "POST", { action, name, id });
			if (typeof result === "string") setCode(result);
			setName("");
			await refresh();
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : ui.requestFailed);
		} finally {
			setBusy(false);
		}
	}

	return (
		<section className={styles.panel}>
			<Credit />
			<h2>{ui.team.recovery}</h2>
			<p>{ui.team.recoveryHelp}</p>
			<Button disabled={busy} onClick={() => change("recovery")}>
				{ui.team.generate}
			</Button>
			{team?.member === "admin" && (
				<>
					<h2>{ui.team.editors}</h2>
					<p>{ui.team.editorsHelp}</p>
					<form
						onSubmit={(event) => {
							event.preventDefault();
							void change("invite");
						}}
					>
						<input
							aria-label={ui.team.editorName}
							placeholder={ui.team.editorName}
							value={name}
							required
							maxLength={80}
							onChange={(event) => setName(event.target.value)}
						/>
						<Button primary disabled={busy}>
							{ui.team.invite}
						</Button>
					</form>
				</>
			)}
			{code && (
				<div>
					<strong>{ui.team.code}</strong>
					<code>{code}</code>
					<Button onClick={() => setCode("")}>{ui.team.hideCode}</Button>
				</div>
			)}
			<p role="alert">{error}</p>
			{team?.members.map((item) => (
				<div key={item.id}>
					<strong>{item.name}</strong>
					<span>{item.devices ? ui.team.passkeys(item.devices) : ui.team.pending}</span>
					{item.id !== "admin" && (
						<Button
							disabled={busy}
							onClick={() => {
								if (confirm(ui.team.confirmRemove(item.name))) void change("remove", item.id);
							}}
						>
							{ui.team.remove}
						</Button>
					)}
				</div>
			))}
		</section>
	);
}
