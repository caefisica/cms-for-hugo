import { useEffect, useRef, useState } from "react";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import {
	createRootRouteWithContext,
	createRoute,
	createRouter,
	Link,
	RouterProvider,
	Outlet,
	useMatch,
	useNavigate,
} from "@tanstack/react-router";
import { Article } from "./Article";
import { request, type Document } from "./client";
import { Dashboard } from "./Dashboard";
import { Finder } from "./Finder";
import { MediaView } from "./Media";
import { NewPage } from "./NewPage";
import type { NewPageDraft } from "./pageKinds";
import { PageList } from "./PageList";
import { readListSearch, type ListSearch } from "./listSearch";
import { Publications } from "./Publications";
import { articleQuery, libraryQuery, modelsQuery, refreshSite } from "./queries";
import { Sidebar } from "./Sidebar";
import { Staging } from "./Staging";
import { Team } from "./Team";
import { WorkspaceContext, type WorkspaceTools } from "./workspaceContext";
import styles from "./Shell.module.css";

interface Account {
	onBackup(): Promise<void>;
	onSignOut(): Promise<void>;
}

const root = createRootRouteWithContext<Account & { queryClient: QueryClient }>()({
	component: Shell,
	loader: ({ context }) => {
		void context.queryClient.prefetchQuery(libraryQuery);
	},
	notFoundComponent: () => (
		<section className={styles.problem}>
			<p>Nothing lives at this address.</p>
			<Link to="/">Go to the dashboard</Link>
		</section>
	),
});

const index = createRoute({ getParentRoute: () => root, path: "/", component: Dashboard });

const list = createRoute({
	getParentRoute: () => root,
	path: "/pages",
	validateSearch: readListSearch,
	component: PageList,
});

const staging = createRoute({
	getParentRoute: () => root,
	path: "/staging",
	/** The pages that arrive already chosen. */
	validateSearch: ({ pages }: Record<string, unknown>): { pages?: string[] } => ({
		pages: Array.isArray(pages) ? pages.map(String) : undefined,
	}),
	component: Staging,
});

const publications = createRoute({ getParentRoute: () => root, path: "/publications", component: Publications });
const media = createRoute({ getParentRoute: () => root, path: "/media", component: MediaView });
const team = createRoute({ getParentRoute: () => root, path: "/team", component: Team });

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
		<section className={styles.problem} role="alert">
			<p>{error instanceof Error ? error.message : "Unable to open page"}</p>
			<Link to="/pages">Back to pages</Link>
		</section>
	),
});

function ArticleRoute() {
	const doc = article.useLoaderData();
	return <Article key={doc.id} initial={doc} />;
}

const routeTree = root.addChildren([index, list, article, staging, publications, media, team]);

function createAdminRouter(account: Account, queryClient: QueryClient) {
	return createRouter({
		routeTree,
		context: { ...account, queryClient },
		basepath: "/admin",
		defaultPreload: "intent",
		defaultPreloadStaleTime: 0,
		scrollRestoration: true,
		scrollToTopSelectors: ["main"],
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
	const openPage = useMatch({ from: article.id, shouldThrow: false })?.loaderData;
	const listSearch = useMatch({ from: list.id, shouldThrow: false })?.search;
	const navigate = useNavigate();

	const library = useQuery(libraryQuery);
	const models = useQuery(modelsQuery);
	const newPage = useRef<HTMLDialogElement>(null);
	const finder = useRef<HTMLDialogElement>(null);
	const [lastList, setLastList] = useState<ListSearch>({});
	const [notice, setNotice] = useState("");
	const [error, setError] = useState("");
	const [busy, setBusy] = useState(false);

	useEffect(() => {
		if (listSearch) setLastList(listSearch);
	}, [listSearch]);

	async function run(task: () => Promise<string | void>) {
		if (busy) return;
		setBusy(true);
		setNotice("");
		setError("");
		try {
			setNotice((await task()) ?? "");
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : "Request failed");
		} finally {
			setBusy(false);
		}
	}

	async function create(draft: NewPageDraft) {
		const doc = await request<Document>("pages", "POST", draft);
		queryClient.setQueryData(articleQuery(doc.id).queryKey, doc);
		await navigate({ to: "/pages/$id", params: { id: doc.id } });
		newPage.current?.close();
		void queryClient.invalidateQueries(libraryQuery);
	}

	const tools: WorkspaceTools = {
		library: library.data,
		busy,
		lastList,
		run: (task) => void run(task),
		startPage: () => {
			setError("");
			newPage.current?.showModal();
		},
		openFinder: () => finder.current?.showModal(),
	};

	return (
		<WorkspaceContext value={tools}>
			<div className={styles.app}>
				<Sidebar
					openPage={openPage}
					language={listSearch?.language}
					onBackup={() =>
						void run(async () => {
							await onBackup();
							return "Passkey added";
						})
					}
					onSignOut={() =>
						void run(async () => {
							await onSignOut();
							queryClient.clear();
						})
					}
					onImport={() =>
						void run(async () => {
							const result = await request<{ count: number }>("import", "POST");
							await refreshSite(queryClient);
							return result.count + " Markdown paths synced";
						})
					}
				/>
				<main className={styles.sheet} aria-busy={busy} data-scroll-restoration-id="sheet">
					<p className={styles.message} role="status">
						{notice}
					</p>
					<p className={styles.failure} role="alert">
						{error || library.error?.message}
					</p>
					<Outlet />
				</main>
			</div>
			<Finder dialog={finder} />
			<NewPage
				dialog={newPage}
				message={error}
				busy={busy}
				models={models.data ?? []}
				pages={library.data?.pages ?? []}
				languages={library.data?.languages ?? []}
				browsedLanguage={lastList.language ?? ""}
				onCreate={(draft) => void run(() => create(draft))}
			/>
		</WorkspaceContext>
	);
}
