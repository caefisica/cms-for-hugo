import { lazy, Suspense, startTransition, useEffect, useState } from "react";
import { startAuthentication, startRegistration } from "@simplewebauthn/browser";
import { Fingerprint, Key } from "@phosphor-icons/react";
import { request } from "./client";
import { Brand } from "./Brand";
import { Button } from "./Button";
import { ui } from "./interfaceText";
import { invitationCode, leaveFor, providerNames, takeLoginProblem, type ProviderName } from "./providerLogin";
import { ProviderMark } from "./ProviderMark";
import styles from "./Access.module.css";

const loadWorkspace = () => import("./Workspace");
const Workspace = lazy(() => loadWorkspace().then(({ Workspace }) => ({ default: Workspace })));

interface Session {
	signedIn: boolean;
	/** Whether anyone can sign in yet. */
	enrolled: boolean;
	providers: ProviderName[];
}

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
	const [redeem, setRedeem] = useState(Boolean(invitationCode));
	const [session, setSession] = useState<Session>();
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");

	useEffect(() => {
		request<Session>("session")
			.then((found) => {
				setSession(found);
				if (!found.signedIn) setError(takeLoginProblem());
			})
			.catch(() => setError(ui.access.unreachable));
	}, []);

	async function authenticate(secret?: string) {
		setBusy(true);
		setError("");
		try {
			void loadWorkspace().catch(() => {});
			await authenticateDevice(redeem || !session?.enrolled, secret);
			setRedeem(false);
			startTransition(() => setSession({ ...session!, signedIn: true, enrolled: true }));
		} catch (cause) {
			setError(
				cause instanceof Error && cause.name === "NotAllowedError"
					? ui.access.canceled
					: session?.enrolled && !redeem
						? ui.access.signInFailed
						: ui.access.registerFailed,
			);
		} finally {
			setBusy(false);
		}
	}

	async function authenticateWith(provider: ProviderName, secret?: string) {
		setBusy(true);
		setError("");
		try {
			await leaveFor(provider, secret);
		} catch {
			setError(secret ? ui.providerLogin.codeRefused : ui.providerLogin.problems.failed);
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
						setSession({ ...session, signedIn: false });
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
	const redeemHelp = invitationCode ? ui.access.invitedHelp : ui.access.registerHelp;
	const help = redeem ? redeemHelp : setup ? ui.access.setupHelp : ui.access.signInHelp;
	const providers = session?.enrolled ? session.providers : [];
	return (
		<main className={styles.screen}>
			<section className={styles.panel}>
				<Brand />
				<h1>{redeem ? ui.access.registerHeading : setup ? ui.access.setupHeading : ui.access.signInHeading}</h1>
				{session && (
					<form
						className={styles.form}
						onSubmit={(event) => {
							event.preventDefault();
							const { submitter } = event.nativeEvent as SubmitEvent;
							const secret = new FormData(event.currentTarget).get("secret");
							const code = typeof secret === "string" ? secret.trim() : undefined;
							const provider = providers.find((name) => name === (submitter as HTMLButtonElement | null)?.value);
							void (provider ? authenticateWith(provider, code) : authenticate(code));
						}}
					>
						<Fingerprint size={42} weight="duotone" color="var(--accent)" />
						<p>{help}</p>
						{setup && (
							<label>
								{redeem ? ui.access.invitationCode : ui.access.setupCode}
								<input
									name="secret"
									type="password"
									autoComplete="off"
									defaultValue={redeem ? invitationCode : ""}
									required
								/>
							</label>
						)}
						<Button disabled={busy} primary>
							<Key size={18} />
							{busy ? ui.access.waiting : setup ? ui.access.create : ui.access.signIn}
						</Button>
						{providers.length > 0 && (
							<div className={styles.providers}>
								<span className={styles.or}>{ui.providerLogin.or}</span>
								{providers.map((provider) => (
									<Button key={provider} value={provider} disabled={busy}>
										<ProviderMark provider={provider} />
										{ui.providerLogin.continueWith(providerNames[provider])}
									</Button>
								))}
							</div>
						)}
						{session.enrolled && (
							<Button
								type="button"
								disabled={busy}
								onClick={() => {
									setError("");
									setRedeem(!redeem);
								}}
							>
								{redeem ? ui.access.back : ui.access.useCode}
							</Button>
						)}
					</form>
				)}
				{error && <p role="alert">{error}</p>}
			</section>
		</main>
	);
}
