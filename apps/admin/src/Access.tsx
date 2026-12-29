import { lazy, Suspense, startTransition, useEffect, useState } from "react";
import { startAuthentication, startRegistration } from "@simplewebauthn/browser";
import { Fingerprint, Key } from "@phosphor-icons/react";
import { request } from "./client";
import { Brand } from "./Brand";
import { Button } from "./Button";
import styles from "./Access.module.css";

const loadWorkspace = () => import("./Workspace");
const Workspace = lazy(() => loadWorkspace().then(({ Workspace }) => ({ default: Workspace })));
type Session = { signedIn: boolean; enrolled: boolean };

async function authenticateDevice(register: boolean, secret?: string) {
	const action = register ? "register" : "login";
	const options = await request<
		Parameters<typeof startRegistration>[0]["optionsJSON"] & Parameters<typeof startAuthentication>[0]["optionsJSON"]
	>("options", "POST", { action, secret });
	const result = register
		? await startRegistration({ optionsJSON: options })
		: await startAuthentication({ optionsJSON: options });
	await request("verify", "POST", result);
}

export function Access() {
	const [redeem, setRedeem] = useState(false);
	const [session, setSession] = useState<Session>();
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");

	useEffect(() => {
		request<Session>("session")
			.then(setSession)
			.catch(() => setError("Could not reach this site's sign-in service. Check the address and reload."));
	}, []);

	async function authenticate(secret?: string) {
		setBusy(true);
		setError("");
		try {
			void loadWorkspace().catch(() => {});
			await authenticateDevice(redeem || !session?.enrolled, secret);
			setRedeem(false);
			startTransition(() => setSession({ signedIn: true, enrolled: true }));
		} catch (cause) {
			setError(
				cause instanceof Error && cause.name === "NotAllowedError"
					? "Passkey request canceled. Try again."
					: session?.enrolled && !redeem
						? "Could not sign in. Try a registered passkey."
						: "Could not create a passkey. Check the setup code and try again.",
			);
		} finally {
			setBusy(false);
		}
	}

	if (session?.signedIn)
		return (
			<Suspense
				fallback={
					<main className={styles.screen} aria-busy="true">
						<Brand />
					</main>
				}
			>
				<Workspace
					onBackup={() => authenticateDevice(true)}
					onSignOut={async () => {
						await request("logout", "POST");
						setSession({ signedIn: false, enrolled: true });
					}}
				/>
			</Suspense>
		);

	if (!session && !error)
		return (
			<main className={styles.screen} aria-busy="true">
				<Brand />
			</main>
		);
	const setup = session && (!session.enrolled || redeem);
	return (
		<main className={styles.screen}>
			<section className={styles.panel}>
				<Brand />
				<h1>{redeem ? "Register a new device" : setup ? "Set up your passkey" : "Sign in to your workspace"}</h1>
				{session && (
					<form
						className={styles.form}
						onSubmit={(event) => {
							event.preventDefault();
							const secret = new FormData(event.currentTarget).get("secret");
							void authenticate(typeof secret === "string" ? secret : undefined);
						}}
					>
						<Fingerprint size={42} weight="duotone" color="var(--accent)" />
						<p>
							{setup
								? redeem
									? "Paste your invitation or recovery code, then approve the device prompt. Recovery replaces all previous passkeys."
									: "Enter the site setup code, then approve your device prompt. After registration, open Team to save a recovery code."
								: "Use your fingerprint, face, device PIN or security key."}
						</p>
						{setup && (
							<label>
								{redeem ? "Invitation or recovery code" : "Setup code"}
								<input name="secret" type="password" autoComplete="off" required />
							</label>
						)}
						<Button disabled={busy} primary>
							<Key size={18} />
							{busy ? "Waiting for device…" : setup ? "Create passkey" : "Sign in with a passkey"}
						</Button>
						{session.enrolled && (
							<Button
								type="button"
								disabled={busy}
								onClick={() => {
									setError("");
									setRedeem(!redeem);
								}}
							>
								{redeem ? "Back to sign in" : "Use invitation or recovery code"}
							</Button>
						)}
					</form>
				)}
				{error && <p role="alert">{error}</p>}
			</section>
		</main>
	);
}
