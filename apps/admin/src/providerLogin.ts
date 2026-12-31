import { request } from "./client";
import { ui } from "./interfaceText";

export type ProviderName = "github" | "google";

export const providerNames: Record<ProviderName, string> = { github: "GitHub", google: "Google" };

/**
 * What the address said when the admin opened: the code of an invitation link, or why GitHub or
 * Google signed nobody in. It leaves the address at once, so a code stays out of the history.
 */
const arrival = readArrival();

function readArrival() {
	const fields = new URLSearchParams(location.hash.slice(1));
	const found = { invitation: fields.get("invite") ?? "", problem: fields.get("login") ?? "" };
	if (found.invitation || found.problem) history.replaceState(history.state, "", location.pathname + location.search);
	return found;
}

export const invitationCode = arrival.invitation;

export function invitationLink(code: string) {
	return `${location.origin}/admin/#invite=${code}`;
}

/** Says once why GitHub or Google signed nobody in. */
export function takeLoginProblem() {
	const { problem } = arrival;
	arrival.problem = "";
	return problem ? (ui.providerLogin.problems[problem] ?? ui.providerLogin.problems.failed) : "";
}

/** Leaves for GitHub or Google. A code connects the account to the person it was made for. */
export async function leaveFor(provider: ProviderName, secret?: string) {
	location.assign(await request<string>("logins/" + provider, "POST", { secret }));
}
