import { useEffect, useMemo, useRef } from "react";
import { Loader2 } from "lucide-react";

import type { EditableDocument, ProjectType } from "~/services";
import type { DocKey } from "~/lib/document-types";
import type { OutlineItem } from "~/lib/document-content";
import { numberHeadings, orderContent } from "~/lib/docx/bind";
import { DocumentOutline } from "../DocumentOutline";
import { WordDocument, type WordEditorState } from "./WordDocument";
import { projectFieldsOf, sectionDomId, sectionIdMap } from "./wordHelpers";
import { useWordFile } from "./useWordFile";

type WordPreviewProps = {
	projectId: string;
	project?: ProjectType;
	docKey: DocKey;
	document: EditableDocument;
	/** Shown instead when the Word file can't be opened; `retry` asks the backend again. */
	fallback: (error: unknown, retry: () => void) => React.ReactNode;
};

const noChange = () => undefined;

/**
 * Read-only view of a generated document, page by page exactly as the editor
 * shows it (the same Word file and the same layout).
 */
export function WordPreview({ projectId, project, docKey, document, fallback }: WordPreviewProps) {
	const word = useWordFile(projectId, docKey);
	const printed = useMemo(() => projectFieldsOf(project), [project]);
	const { load } = word;
	const loaded = useRef<string | null>(null);

	// (Re)load when the saved content or the project details change.
	const signature = useMemo(() => JSON.stringify([document.content, printed]), [document.content, printed]);
	useEffect(() => {
		if (loaded.current === signature) return;
		loaded.current = signature;
		load({ content: document.content, project: printed }).catch(() => undefined);
	}, [document.content, load, printed, signature]);

	const state = useMemo<WordEditorState | null>(
		() =>
			word.bound
				? { content: orderContent(document.content, word.bound.order), renames: {}, project: printed, added: [] }
				: null,
		[document.content, printed, word.bound],
	);

	const outline = useMemo<OutlineItem[]>(() => {
		if (!word.bound || !state) return [];
		const numbers = numberHeadings(word.bound, state.content, state.renames);
		const ids = sectionIdMap(word.bound, state.renames, state.added);
		return Object.keys(state.content).map((key) => ({
			id: sectionDomId(ids.get(key) ?? key),
			title: key,
			number: numbers.sections.get(key),
			children: [],
		}));
	}, [state, word.bound]);

	if (word.status === "error") {
		const retry = () => {
			load({ content: document.content, project: printed, refresh: true }).catch(() => undefined);
		};
		return <>{fallback(word.error, retry)}</>;
	}

	if (!word.bound || !state) {
		return (
			<div
				role="status"
				className="flex items-center justify-center gap-2 rounded-xl bg-[#e8eaed] px-4 py-24 text-sm text-muted-foreground"
			>
				<Loader2 className="size-4 animate-spin" />
				Opening the Word file…
			</div>
		);
	}

	return (
		<div className="grid gap-6 xl:grid-cols-[14rem_minmax(0,1fr)]">
			<aside className="hidden xl:block">
				<DocumentOutline items={outline} className="sticky top-6 max-h-[calc(100vh-3rem)] overflow-y-auto raise-scroll" />
			</aside>
			<div className="min-w-0 overflow-x-auto rounded-xl bg-[#e8eaed] px-4 py-8">
				<WordDocument
					bound={word.bound}
					state={state}
					printedProject={printed}
					editable={false}
					onChange={noChange}
				/>
			</div>
		</div>
	);
}
