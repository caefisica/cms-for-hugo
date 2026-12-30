import { useState, useEffect } from "react";
import { Button } from "./Button";
import { request } from "./client";
import { Credit } from "./Credit";
import { ViewHeader } from "./ViewHeader";
import styles from "./Team.module.css";

interface Membership {
	member: string;
	members: { id: string; name: string; devices: number }[];
}

export function Team() {
	return (
		<>
			<ViewHeader title="Team" />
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
		refresh().catch((cause) => setError(String(cause)));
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
			setError(String(cause));
		} finally {
			setBusy(false);
		}
	}

	return (
		<section className={styles.panel}>
			<Credit />
			<h2>Account recovery</h2>
			<p>
				Store the one-time code privately. It expires in a year. Generating a new code replaces your previous one. Using
				it removes your old passkeys and sessions.
			</p>
			<Button disabled={busy} onClick={() => change("recovery")}>
				Generate recovery code
			</Button>
			{team?.member === "admin" && (
				<>
					<h2>Editors</h2>
					<p>
						Editors can edit and publish all content. Share the one-time invitation privately. It expires after 24
						hours.
					</p>
					<form
						onSubmit={(event) => {
							event.preventDefault();
							void change("invite");
						}}
					>
						<input
							aria-label="Editor name"
							placeholder="Editor name"
							value={name}
							required
							maxLength={80}
							onChange={(event) => setName(event.target.value)}
						/>
						<Button primary disabled={busy}>
							Invite editor
						</Button>
					</form>
				</>
			)}
			{code && (
				<div>
					<strong>One-time code</strong>
					<code>{code}</code>
					<Button onClick={() => setCode("")}>Hide code</Button>
				</div>
			)}
			<p role="alert">{error}</p>
			{team?.members.map((item) => (
				<div key={item.id}>
					<strong>{item.name}</strong>
					<span>{!item.devices ? "Pending" : item.devices === 1 ? "1 passkey" : item.devices + " passkeys"}</span>
					{item.id !== "admin" && (
						<Button
							disabled={busy}
							onClick={() => {
								if (confirm("Revoke access for " + item.name + "?")) void change("remove", item.id);
							}}
						>
							Remove
						</Button>
					)}
				</div>
			))}
		</section>
	);
}
