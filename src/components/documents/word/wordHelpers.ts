import { resolvePath, type BoundDocument, type ProjectField, type ProjectFields, type Renames } from "~/lib/docx/bind";
import type { ProjectType } from "~/services";

/** Project details that the Word file prints on its cover and sign-off pages. */
export const PROJECT_FIELDS: ProjectField[] = ["projectName", "clientName", "projectManager", "productOwner", "businessAnalysts"];

export const projectFieldsOf = (project: ProjectType | undefined): ProjectFields =>
	Object.fromEntries(PROJECT_FIELDS.map((f) => [f, project?.[f] ?? ""])) as ProjectFields;

/** Id prefix of sections added in the editor (cannot clash with a real heading). */
export const NEW_SECTION_PREFIX = "\u0000new-section-";

/** DOM id of a section heading (for the outline), stable while the heading is renamed. */
export const sectionDomId = (sectionId: string) =>
	`word-section-${sectionId.replace(/[^a-z0-9]+/gi, "-").replace(/^-+|-+$/g, "").toLowerCase() || "x"}`;

/** Current top-level key → the id the section was created with (stable across renames). */
export function sectionIdMap(bound: BoundDocument, renames: Renames, added: string[]) {
	const map = new Map<string, string>();
	for (const id of bound.sections.keys()) map.set(resolvePath([id], renames)[0] as string, id);
	for (const id of added) map.set(resolvePath([id], renames)[0] as string, id);
	return map;
}

/** Bold for the text selected in the document (values only: headings and labels can't be bold). */
export function toggleSelectionBold(): boolean {
	const active = document.activeElement as HTMLElement | null;
	if (!active?.matches?.("[data-edit-id]") || active.dataset.allowBold !== "true") return false;
	const selection = window.getSelection();
	if (!selection || selection.isCollapsed) return false;
	document.execCommand("bold");
	return true;
}
