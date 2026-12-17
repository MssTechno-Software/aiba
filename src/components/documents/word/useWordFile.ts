import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";

import type { DocContent } from "~/lib/document-content";
import type { DocKey } from "~/lib/document-types";
import { bindDocument, type BoundDocument, type ProjectFields } from "~/lib/docx/bind";
import { disposeDocx, parseDocx } from "~/lib/docx/parse";
import {
	brdSrdLinksKey,
	fetchDocumentFile,
	getBrdSrdLinks,
	documentLink,
	requirementsServices,
	type BrdSrdLinks,
} from "~/services";

type LoadOptions = {
	content: DocContent;
	project: ProjectFields;
	/** A link the backend just returned (PUT); otherwise the cached or a fresh link is used. */
	link?: string;
	/** Ask the backend for the links again instead of reusing the cached answer (Retry). */
	refresh?: boolean;
};

/** Documents whose Word file was already rebuilt this session ("projectId:docKey"). */
const rebuiltFiles = new Set<string>();

export type WordFileState =
	| { status: "idle" | "loading"; bound?: undefined; error?: undefined }
	| { status: "ready"; bound: BoundDocument; error?: undefined }
	| { status: "error"; bound?: undefined; error: unknown };

/**
 * Loads the generated Word file of a BRD / SRS and connects it to the saved
 * content (see ~/lib/docx/bind).
 *
 * Uses the download link the app already holds. If that file does not show
 * the saved content (e.g. it was built before the last save), the backend is
 * asked once to rebuild the files (GET /documentation/BRD-SRC) and the new
 * file is used.
 */
export function useWordFile(projectId: string, docKey: DocKey) {
	const queryClient = useQueryClient();
	const [state, setState] = useState<WordFileState>({ status: "idle" });
	const current = useRef<BoundDocument | null>(null);
	const request = useRef(0);

	useEffect(
		() => () => {
			disposeDocx(current.current?.docx);
			current.current = null;
		},
		[],
	);

	const load = useCallback(
		async ({ content, project, link, refresh }: LoadOptions): Promise<BoundDocument> => {
			const id = ++request.current;
			setState((s) => (s.status === "ready" ? s : { status: "loading" }));
			const key = brdSrdLinksKey(projectId);
			const linkOf = (links: BrdSrdLinks | null) => documentLink(links, docKey === "brd" ? "brd" : "srs");

			const attempt = async (rebuild: boolean): Promise<BoundDocument> => {
				let fileLink = rebuild ? undefined : link;
				if (!fileLink) {
					let links: BrdSrdLinks | null;
					if (rebuild) {
						links = await getBrdSrdLinks(projectId);
						queryClient.setQueryData(key, links);
					} else {
						// The shared links query (same key and request as useBrdSrdLinks): reuses
						// the cached links, or joins the request already in flight, so a page
						// that also shows the links asks the backend only once.
						const shared = await queryClient.fetchQuery({
							queryKey: key,
							queryFn: () => requirementsServices.fetchBrdSrdLinks(projectId),
							staleTime: refresh ? 0 : Infinity,
							retry: false,
						});
						// Null: the backend answered 404 (it gives no links unless both the BRD
						// and the SRC exist). documentLink() turns that into a clear error.
						links = shared;
					}
					fileLink = linkOf(links);
				}
				const docx = await parseDocx(await fetchDocumentFile(fileLink));
				const bound = bindDocument(docx, content, project);
				// A whole section of the saved content missing from the file means the
				// file is older than the content: ask the backend to rebuild it, once per
				// project and document while the app is open. Rebuilding regenerates both
				// Word files, so single values that do not match never trigger it (they
				// stay readable and are kept unchanged on save).
				const rebuildKey = `${projectId}:${docKey}`;
				if (!rebuild && bound.missingSections.length > 0 && !rebuiltFiles.has(rebuildKey)) {
					rebuiltFiles.add(rebuildKey);
					disposeDocx(docx);
					return attempt(true);
				}
				if (import.meta.env.DEV && (bound.missingSections.length > 0 || bound.unbound.length > 0)) {
					console.warn(`[RAISE] ${docKey.toUpperCase()} Word file does not show all saved content`, {
						missingSections: bound.missingSections,
						unbound: bound.unbound,
					});
				}
				return bound;
			};

			try {
				const bound = await attempt(false);
				if (id !== request.current) {
					disposeDocx(bound.docx);
					throw new Error("superseded");
				}
				const previous = current.current;
				current.current = bound;
				setState({ status: "ready", bound });
				// The previous file's images are released once the new one is shown.
				if (previous) setTimeout(() => disposeDocx(previous.docx), 0);
				return bound;
			} catch (error) {
				// A failed reload (e.g. after a save) keeps the document that is shown.
				if (id === request.current) {
					const shown = current.current;
					setState(shown ? { status: "ready", bound: shown } : { status: "error", error });
				}
				throw error;
			}
		},
		[docKey, projectId, queryClient],
	);

	return { ...state, load };
}
