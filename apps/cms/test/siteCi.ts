import { beforeAll, spyOn } from "bun:test";
import { exportJWK, generateKeyPair, SignJWT, type CryptoKey, type JWK } from "jose";

export const ORIGIN = "https://cms.example.com";

let privateKey: CryptoKey;
let publicKey: JWK;

/** Signs tokens as GitHub does for a workflow on the main branch of school/site. */
export function useGitHubTokens() {
	beforeAll(async () => {
		const pair = await generateKeyPair("RS256");
		privateKey = pair.privateKey;
		publicKey = { ...(await exportJWK(pair.publicKey)), kid: "github", alg: "RS256" };
	});
}

export function serveSigningKeys() {
	spyOn(globalThis, "fetch").mockImplementation((async () => Response.json({ keys: [publicKey] })) as never);
}

export function identity(claims: object, audience = ORIGIN, issuer = "https://token.actions.githubusercontent.com") {
	return new SignJWT({ repository: "school/site", ref: "refs/heads/main", ...claims })
		.setProtectedHeader({ alg: "RS256", kid: "github" })
		.setIssuer(issuer)
		.setAudience(audience)
		.setIssuedAt()
		.setExpirationTime("5m")
		.sign(privateKey);
}
