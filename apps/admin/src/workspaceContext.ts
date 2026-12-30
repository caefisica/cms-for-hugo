import { createContext, useContext } from "react";
import type { Library } from "./client";
import type { ListSearch } from "./listSearch";

/** What every view of the workspace shares. */
export interface WorkspaceTools {
	/** Missing while the pages load. */
	library?: Library;
	busy: boolean;
	/** The list that was open last, so that a page can lead back to it. */
	lastList: ListSearch;
	/** Does one task, shows that it runs, and says what it answered or why it failed. */
	run(task: () => Promise<string | void>): void;
	startPage(): void;
	openFinder(): void;
}

export const WorkspaceContext = createContext<WorkspaceTools | null>(null);

export function useWorkspace() {
	const tools = useContext(WorkspaceContext);
	if (!tools) throw new Error("This view belongs inside the workspace");
	return tools;
}
