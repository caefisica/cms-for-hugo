import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Button } from "./Button";
import { request, type Profile } from "./client";
import { profileQuery } from "./queries";
import styles from "./Credit.module.css";

/** How the site's Git history names the person who is signed in. */
export function Credit() {
	const { data: profile } = useQuery(profileQuery);
	return profile ? <CreditForm key={profile.id} profile={profile} /> : null;
}

function CreditForm({ profile }: { profile: Profile }) {
	const [name, setName] = useState(profile.name);
	const [login, setLogin] = useState(profile.login ?? "");
	const client = useQueryClient();

	const save = useMutation({
		mutationFn: () => request<Profile>("profile", "PUT", { name, login: login.trim() || null }),
		onSuccess: (saved) => {
			client.setQueryData(profileQuery.queryKey, saved);
			setName(saved.name);
			setLogin(saved.login ?? "");
		},
	});

	function submit(event: FormEvent) {
		event.preventDefault();
		save.mutate();
	}

	return (
		<form className={styles.credit} onSubmit={submit}>
			<h2>Your name on the site's changes</h2>
			<p>Changes you publish name you in the site's Git history. On a public repository, anyone can read it.</p>

			<label className={styles.field}>
				Public name
				<input value={name} required maxLength={80} onChange={(event) => setName(event.target.value)} />
			</label>
			{profile.canLink && (
				<label className={styles.field}>
					GitHub username (optional)
					<input
						value={login}
						autoCapitalize="none"
						spellCheck={false}
						aria-describedby="github-hint"
						onChange={(event) => setLogin(event.target.value)}
					/>
					<small id="github-hint" className={styles.hint}>Links the changes to your GitHub profile.</small>
				</label>
			)}

			{profile.github && (
				<p className={styles.linked}>
					<img
						className={styles.avatar}
						src={`https://avatars.githubusercontent.com/u/${profile.github}?s=48`}
						alt=""
						width="24"
						height="24"
					/>
					Linked to {profile.login}
				</p>
			)}
			<Button primary disabled={save.isPending}>
				Save name
			</Button>
			<p role="status">{save.isSuccess && "Saved. New changes will use this name."}</p>
			{save.error && <p role="alert">{save.error.message}</p>}
		</form>
	);
}
