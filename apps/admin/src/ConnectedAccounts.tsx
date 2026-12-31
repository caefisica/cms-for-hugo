import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "./Button";
import { request } from "./client";
import { ui } from "./interfaceText";
import { leaveFor, providerNames, takeLoginProblem, type ProviderName } from "./providerLogin";
import { ProviderMark } from "./ProviderMark";
import { profileQuery } from "./queries";
import styles from "./ConnectedAccounts.module.css";

export interface ConnectedAccount {
	provider: ProviderName;
	/** The username at GitHub or the email address at Google. */
	label: string;
}

interface ConnectedAccountsProps {
	providers: ProviderName[];
	accounts: ConnectedAccount[];
	onChange(): Promise<void>;
}

/** The GitHub and Google accounts that sign this person in. */
export function ConnectedAccounts({ providers, accounts, onChange }: ConnectedAccountsProps) {
	const [arrivalProblem] = useState(takeLoginProblem);
	const client = useQueryClient();

	const connect = useMutation({ mutationFn: (provider: ProviderName) => leaveFor(provider) });
	const disconnect = useMutation({
		mutationFn: (provider: ProviderName) => request("logins/" + provider, "DELETE"),
		onSuccess: async () => {
			await client.invalidateQueries({ queryKey: profileQuery.queryKey });
			await onChange();
		},
	});

	const busy = connect.isPending || disconnect.isPending;
	const problem = disconnect.error?.message ?? connect.error?.message ?? arrivalProblem;

	return (
		<section className={styles.accounts}>
			<h2>{ui.providerLogin.heading}</h2>
			<p>{ui.providerLogin.help(providers.map((provider) => providerNames[provider]))}</p>
			{providers.includes("github") && <p>{ui.providerLogin.githubCredit}</p>}

			<ul className={styles.list}>
				{providers.map((provider) => {
					const account = accounts.find((one) => one.provider === provider);
					const name = providerNames[provider];
					return (
						<li key={provider} className={styles.account}>
							<ProviderMark provider={provider} />
							<strong>{name}</strong>
							<span className={styles.label}>{account?.label ?? ui.providerLogin.notConnected}</span>
							{account ? (
								<Button
									disabled={busy}
									aria-label={ui.providerLogin.disconnectFrom(name)}
									onClick={() => disconnect.mutate(provider)}
								>
									{ui.providerLogin.disconnect}
								</Button>
							) : (
								<Button
									disabled={busy}
									aria-label={ui.providerLogin.connectTo(name)}
									onClick={() => connect.mutate(provider)}
								>
									{ui.providerLogin.connect}
								</Button>
							)}
						</li>
					);
				})}
			</ul>
			{problem && <p role="alert">{problem}</p>}
		</section>
	);
}
