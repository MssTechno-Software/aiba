import { useSyncExternalStore } from "react";

import type { DocContent } from "./document-content";
import type { DocKey } from "./document-types";
import type { ProjectFields, Renames } from "./docx/bind";

/*
 * Unsaved editor changes, kept in memory for the current browser session.
 *
 * If the user leaves the editor without saving (e.g. through the sidebar),
 * their edits are still there when they reopen it. Drafts are never written to
 * localStorage or sessionStorage: the backend remains the only store of saved
 * documents, and a page refresh discards unsaved drafts (the browser asks
 * before leaving a page with unsaved changes).
 */

export type DocumentDraft = {
	content: DocContent;
	/** Word editor: renamed headings, project details and added sections. */
	editor?: { renames: Renames; project: ProjectFields; added: string[] };
	/** JSON of the saved content the draft was started from. */
	baseJson: string;
	updatedAt: number;
};

const drafts = new Map<string, DocumentDraft>();
const listeners = new Set<() => void>();

const keyOf = (projectId: string, docKey: DocKey) => `${projectId}:${docKey}`;

const emit = () => listeners.forEach((listener) => listener());

export const documentDrafts = {
	get(projectId: string, docKey: DocKey): DocumentDraft | undefined {
		return drafts.get(keyOf(projectId, docKey));
	},
	set(projectId: string, docKey: DocKey, draft: DocumentDraft) {
		drafts.set(keyOf(projectId, docKey), draft);
		emit();
	},
	clear(projectId: string, docKey: DocKey) {
		if (drafts.delete(keyOf(projectId, docKey))) emit();
	},
	subscribe(listener: () => void) {
		listeners.add(listener);
		return () => {
			listeners.delete(listener);
		};
	},
};

/** True while the document has unsaved changes from the editor. */
export function useHasDraft(projectId: string | undefined, docKey: DocKey): boolean {
	return useSyncExternalStore(documentDrafts.subscribe, () =>
		projectId ? drafts.has(keyOf(projectId, docKey)) : false,
	);
}
