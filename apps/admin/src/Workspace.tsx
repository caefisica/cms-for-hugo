import { useRef, useState } from "react";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import {
	createRootRouteWithContext,
	createRoute,
	createRouter,
	RouterProvider,
	Outlet,
	useMatch,
	useNavigate,
} from "@tanstack/react-router";
import { request, type Document } from "./client";
import { articleQuery, libraryQuery, modelsQuery, refreshSite } from "./queries";
import { PageBrowser } from "./PageBrowser";
import { NewPage } from "./NewPage";
import type { NewPageDraft } from "./pageKinds";
import { Article } from "./Article";

interface Account {
	onBackup(): Promise<void>;
	onSignOut(): Promise<void>;
}

const root = createRootRouteWithContext<Account & { queryClient: QueryClient }>()({
	component: Shell,
	loader: ({ context }) => {
		void context.queryClient.prefetchQuery(libraryQuery);
	},
});

const index = createRoute({
	getParentRoute: () => root,
	path: "/",
	component: () => null,
});

const article = createRoute({
	getParentRoute: () => root,
	path: "/pages/$id",
	loader: async ({ context, params }) => {
		// The form is arranged once from the models. Without them it shows the page's own fields.
		const models = context.queryClient.ensureQueryData(modelsQuery).catch(() => null);
		const doc = await context.queryClient.fetchQuery(articleQuery(params.id));
		await models;
		return doc;
	},
	component: ArticleRoute,
	errorComponent: ({ error }) => (
		<section role="alert">
			<p>{error instanceof Error ? error.message : "Unable to open page"}</p>
			<a href="/admin/">Return to dashboard</a>
		</section>
	),
});

function ArticleRoute() {
	const doc = article.useLoaderData();
	return <Article key={doc.id} initial={doc} />;
}

const routeTree = root.addChildren([index, article]);

function createAdminRouter(account: Account, queryClient: QueryClient) {
	return createRouter({
		routeTree,
		context: { ...account, queryClient },
		basepath: "/admin",
		defaultPreload: "intent",
		defaultPreloadStaleTime: 0,
	});
}

declare module "@tanstack/react-router" {
	interface Register {
		router: ReturnType<typeof createAdminRouter>;
	}
}

export function Workspace(account: Account) {
	const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { staleTime: 60000, retry: 1 } } }));
	const [router] = useState(() => createAdminRouter(account, client));
	return (
		<QueryClientProvider client={client}>
			<RouterProvider router={router} />
		</QueryClientProvider>
	);
}

function Shell() {
	const { queryClient, onBackup, onSignOut } = root.useRouteContext();
	const editing = useMatch({ from: article.id, shouldThrow: false });
	const navigate = useNavigate();
	const library = useQuery(libraryQuery);
	const models = useQuery(modelsQuery);
	const dialog = useRef<HTMLDialogElement>(null);
	const [language, setLanguage] = useState("");
	const [message, setMessage] = useState("");
	const [busy, setBusy] = useState(false);

	async function run(task: () => Promise<void>) {
		setBusy(true);
		setMessage("");
		try {
			await task();
		} catch (cause) {
			setMessage(cause instanceof Error ? cause.message : "Request failed");
		} finally {
			setBusy(false);
		}
	}

	function open(id: string) {
		return navigate({ to: "/pages/$id", params: { id } });
	}

	async function create(draft: NewPageDraft) {
		const doc = await request<Document>("pages", "POST", draft);
		queryClient.setQueryData(articleQuery(doc.id).queryKey, doc);
		await open(doc.id);
		dialog.current?.close();
		void queryClient.invalidateQueries(libraryQuery);
	}

	return (
		<main aria-busy={busy}>
			<PageBrowser
				editing={!!editing}
				message={message || library.error?.message || ""}
				busy={busy}
				library={library.data}
				language={language}
				onLanguage={setLanguage}
				onBackup={() =>
					run(async () => {
						await onBackup();
						setMessage("Passkey added");
					})
				}
				onSignOut={() =>
					run(async () => {
						await onSignOut();
						queryClient.clear();
					})
				}
				onOpen={open}
				onCreate={() => {
					setMessage("");
					dialog.current?.showModal();
				}}
				onBulk={(pages, action) =>
					run(async () => {
						await request("bulk", "POST", { pages, action });
						await refreshSite(queryClient);
						setMessage("Updated " + pages.length + " pages");
					})
				}
				onImport={() =>
					run(async () => {
						const result = await request<{ count: number }>("import", "POST");
						await refreshSite(queryClient);
						setMessage(result.count + " Markdown paths synced");
					})
				}
			>
				<Outlet />
			</PageBrowser>
			<NewPage
				dialog={dialog}
				message={message}
				busy={busy}
				models={models.data ?? []}
				pages={library.data?.pages ?? []}
				languages={library.data?.languages ?? []}
				browsedLanguage={language}
				onCreate={(draft) => run(() => create(draft))}
			/>
		</main>
	);
}
