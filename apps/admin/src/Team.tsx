import { useState, useEffect } from "react";
import { Button } from "./Button";
import { request } from "./client";
import { ConnectedAccounts, type ConnectedAccount } from "./ConnectedAccounts";
import { Credit } from "./Credit";
import { ViewHeader } from "./ViewHeader";
import { ui } from "./interfaceText";
import { invitationLink, providerNames, type ProviderName } from "./providerLogin";
import styles from "./Team.module.css";

interface Member {
	id: string;
	name: string;
	/** How many passkeys they have. */
	devices: number;
	accounts: ConnectedAccount[];
}

interface Membership {
	member: string;
	/** The signed-in person's own accounts. */
	accounts: ConnectedAccount[];
	providers: ProviderName[];
	/** Everyone with access. Empty for an editor. */
	members: Member[];
}

/** A one-time secret, shown until the person hides it. */
interface Issued {
	label: string;
	value: string;
}

function waysIn({ devices, accounts }: Member) {
	const ways = accounts.map(({ provider }) => providerNames[provider]);
	if (devices) ways.unshift(ui.team.passkeys(devices));
	return ways.join(", ") || ui.team.pending;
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
	const [issued, setIssued] = useState<Issued>();
	const [name, setName] = useState("");
	const [busy, setBusy] = useState(false);

	async function refresh() {
		setTeam(await request<Membership>("team"));
	}
	useEffect(() => {
		refresh().catch((cause) => setError(cause instanceof Error ? cause.message : ui.requestFailed));
	}, []);

	async function change(work: () => Promise<Issued | undefined>) {
		setError("");
		setIssued(undefined);
		setBusy(true);
		try {
			setIssued(await work());
			await refresh();
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : ui.requestFailed);
		} finally {
			setBusy(false);
		}
	}

	async function recover() {
		const code = await request<string>("team", "POST", { action: "recovery" });
		return { label: ui.team.code, value: code };
	}

	async function invite() {
		const code = await request<string>("team", "POST", { action: "invite", name });
		setName("");
		return { label: ui.team.invitation, value: invitationLink(code) };
	}

	async function remove(id: string) {
		await request("team", "POST", { action: "remove", id });
		return undefined;
	}

	return (
		<section className={styles.panel}>
			<Credit />
			{team && team.providers.length > 0 && (
				<ConnectedAccounts providers={team.providers} accounts={team.accounts} onChange={refresh} />
			)}
			<h2>{ui.team.recovery}</h2>
			<p>{ui.team.recoveryHelp}</p>
			<Button disabled={busy} onClick={() => change(recover)}>
				{ui.team.generate}
			</Button>
			{team?.member === "admin" && (
				<>
					<h2>{ui.team.editors}</h2>
					<p>{ui.team.editorsHelp}</p>
					<form
						onSubmit={(event) => {
							event.preventDefault();
							void change(invite);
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
			{issued && (
				<div>
					<strong>{issued.label}</strong>
					<code>{issued.value}</code>
					<Button onClick={() => void navigator.clipboard.writeText(issued.value)}>{ui.team.copy}</Button>
					<Button onClick={() => setIssued(undefined)}>{ui.team.hideCode}</Button>
				</div>
			)}
			<p role="alert">{error}</p>
			{team?.members.map((item) => (
				<div key={item.id}>
					<strong>{item.name}</strong>
					<span>{waysIn(item)}</span>
					{item.id !== "admin" && (
						<Button
							disabled={busy}
							onClick={() => {
								if (confirm(ui.team.confirmRemove(item.name))) void change(() => remove(item.id));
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
