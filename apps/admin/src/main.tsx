import {
	AdminApp,
	loadDateLocale,
	loadMessages,
	type AdminAppProps,
} from "@emdash-cms/admin/internal/app";
import "@emdash-cms/admin/styles.css";
import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";

type Messages = NonNullable<AdminAppProps["messages"]>;

function Boot() {
	const [messages, setMessages] = useState<Messages | null>(null);
	const [error, setError] = useState<string | null>(null);

	useEffect(() => {
		let active = true;
		void Promise.all([loadMessages("en"), loadDateLocale("en").catch(() => undefined)])
			.then(([loaded]) => {
				if (active) setMessages(loaded);
			})
			.catch((cause: unknown) => {
				if (active) setError(cause instanceof Error ? cause.message : String(cause));
			});
		return () => {
			active = false;
		};
	}, []);

	if (error) {
		return (
			<main style={{ padding: "2rem", fontFamily: "system-ui" }}>
				<h1>CMS for Hugo failed to load</h1>
				<p>{error}</p>
			</main>
		);
	}
	if (!messages) return null;
	return <AdminApp locale="en" messages={messages} adminBranding={{ siteName: "CMS for Hugo" }} />;
}

const root = document.getElementById("admin-root");
if (!root) throw new Error("Missing #admin-root");
createRoot(root).render(
	<StrictMode>
		<Boot />
	</StrictMode>,
);
