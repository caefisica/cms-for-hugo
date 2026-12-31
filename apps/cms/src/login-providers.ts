import { createHash } from "node:crypto";

/** A person's account at GitHub or Google. */
export interface ExternalAccount {
	/** The provider's own ID, which stays the same when the person changes their name or address. */
	subject: string;
	/** What the person knows the account by: a username or an email address. */
	label: string;
}

export interface LoginProvider {
	/** The page where the person approves. It sends them back to `callback` with a code. */
	authorizeUrl(request: { callback: string; state: string; verifier: string }): string;
	/** Trades the code for the account. Undefined when the provider refuses it. */
	identify(answer: { callback: string; code: string; verifier: string }): Promise<ExternalAccount | undefined>;
}

export type ProviderName = "github" | "google";
export type LoginProviders = Partial<Record<ProviderName, LoginProvider>>;

export interface ClientCredentials {
	id: string;
	secret: string;
}

const PROVIDER_TIMEOUT = 10_000;

/** Ties the code to this sign-in, so a stolen code is of no use (PKCE). */
function challengeFields(verifier: string) {
	return {
		code_challenge: createHash("sha256").update(verifier).digest("base64url"),
		code_challenge_method: "S256",
	};
}

async function redeemCode(tokenUrl: string, fields: Record<string, string>) {
	const response = await fetch(tokenUrl, {
		method: "POST",
		headers: { Accept: "application/json" },
		body: new URLSearchParams(fields),
		signal: AbortSignal.timeout(PROVIDER_TIMEOUT),
	});
	return response.ok ? ((await response.json()) as Record<string, unknown>) : undefined;
}

export function githubLogin(client: ClientCredentials): LoginProvider {
	return {
		authorizeUrl: ({ callback, state, verifier }) =>
			"https://github.com/login/oauth/authorize?" +
			new URLSearchParams({
				client_id: client.id,
				redirect_uri: callback,
				state,
				prompt: "select_account",
				...challengeFields(verifier),
			}),

		async identify({ callback, code, verifier }) {
			const tokens = await redeemCode("https://github.com/login/oauth/access_token", {
				client_id: client.id,
				client_secret: client.secret,
				redirect_uri: callback,
				code,
				code_verifier: verifier,
			});
			if (typeof tokens?.access_token !== "string") return;

			const response = await fetch("https://api.github.com/user", {
				headers: { Authorization: `Bearer ${tokens.access_token}`, "User-Agent": "cms-for-hugo" },
				signal: AbortSignal.timeout(PROVIDER_TIMEOUT),
			});
			if (!response.ok) return;
			const { id, login } = (await response.json()) as { id: number; login: string };
			return { subject: String(id), label: login };
		},
	};
}

export function googleLogin(client: ClientCredentials): LoginProvider {
	return {
		authorizeUrl: ({ callback, state, verifier }) =>
			"https://accounts.google.com/o/oauth2/v2/auth?" +
			new URLSearchParams({
				client_id: client.id,
				redirect_uri: callback,
				state,
				response_type: "code",
				scope: "openid email",
				prompt: "select_account",
				...challengeFields(verifier),
			}),

		async identify({ callback, code, verifier }) {
			const tokens = await redeemCode("https://oauth2.googleapis.com/token", {
				client_id: client.id,
				client_secret: client.secret,
				redirect_uri: callback,
				grant_type: "authorization_code",
				code,
				code_verifier: verifier,
			});
			if (typeof tokens?.id_token !== "string") return;

			// The token comes straight from Google over TLS, so its signature needs no check.
			const payload = Buffer.from(tokens.id_token.split(".")[1] ?? "", "base64url").toString();
			const { aud, sub, email } = JSON.parse(payload) as Record<string, unknown>;
			if (aud !== client.id || typeof sub !== "string") return;
			return { subject: sub, label: typeof email === "string" ? email : "Google" };
		},
	};
}
