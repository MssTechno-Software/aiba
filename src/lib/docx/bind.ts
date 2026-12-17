/*
 * Connects the generated Word file to the saved document content.
 *
 * The backend builds the BRD / SRS Word file from the JSON document that
 * GET /documentation/edit/{type}/{id} returns and PUT stores. This module
 * walks the Word file and finds, for every paragraph, list item, heading and
 * table cell, the JSON value it was printed from (by comparing the text). The
 * editor then shows the Word file itself, and edits change the JSON value
 * behind each piece of text, which is what PUT expects.
 *
 * Parts of the Word file that are not in the JSON (cover page, revision
 * history, sign-off table, table of contents, header, footer, appendix
 * diagrams) are shown exactly as in the file and are read-only: the backend
 * builds them from the project details when it builds the file.
 *
 * The match is made by comparing text, not by assuming layout rules, so it
 * follows whatever layout the backend uses. Anything that cannot be matched
 * is shown read-only, and JSON values that do not appear in the file are
 * reported (and kept unchanged on save).
 */

import {
	isPlainObject,
	isPrimitive,
	type DocContent,
	type JsonObject,
	type JsonPrimitive,
	type JsonValue,
	type Path,
} from "~/lib/document-content";
import type { DocBlock, DocParagraph, DocTable, DocxDocument } from "./parse";

/** Project details the backend prints on the cover page and in the sign-off table. */
export type ProjectField = "projectName" | "clientName" | "projectManager" | "productOwner" | "businessAnalysts";
export type ProjectFields = Partial<Record<ProjectField, string>>;

export type CellBinding =
	| { kind: "leaf"; path: Path }
	/** An array of plain values printed as one comma-separated cell. */
	| { kind: "joined"; path: Path }
	/** A label cell showing an object key (editing renames the key). */
	| { kind: "key"; path: Path }
	/** A column header showing a record field (editing renames it in every record). */
	| { kind: "field"; arrayPath: Path; field: string }
	/** A value taken from the project details. */
	| { kind: "project"; field: ProjectField };

export type Segment =
	| { kind: "static"; block: DocBlock }
	/** A paragraph showing one plain value. */
	| { kind: "paragraph"; block: DocParagraph; path: Path }
	/** "Error Handling:" style label showing a key. */
	| { kind: "label"; block: DocParagraph; path: Path }
	/** A paragraph showing a project detail (e.g. the project name on the cover). */
	| { kind: "project"; block: DocParagraph; field: ProjectField }
	/** A heading showing a key; numbered headings are renumbered live. */
	| { kind: "heading"; block: DocParagraph; path: Path; level: 1 | 2; numbered: boolean }
	/** A heading such as "FR-001 - Catalogue Search" built from two values. */
	| { kind: "composite"; block: DocParagraph; paths: [Path, Path]; separator: string }
	/** Bullet list of an array of plain values (items can be added and removed). */
	| { kind: "list"; template: DocParagraph; path: Path }
	/** A table whose cells are bound individually (fixed rows). */
	| { kind: "table"; block: DocTable; cells: (CellBinding | null)[][] }
	/** A table of an array of records: one row per record (rows can be added and removed). */
	| { kind: "records"; block: DocTable; path: Path; columns: string[]; headerRows: number }
	/** The table of contents, rebuilt from the headings. */
	| { kind: "toc"; level1: DocParagraph; level2: DocParagraph | null };

export type ContentSection = {
	key: string;
	segments: Segment[];
	/** Heading shows a number ("3. Functional Requirements"). */
	numbered: boolean;
};

export type Templates = {
	heading1: DocParagraph | null;
	paragraph: DocParagraph | null;
	bullet: DocParagraph | null;
};

export type BoundDocument = {
	docx: DocxDocument;
	preamble: Segment[];
	/** Sections found in the Word file, by top-level key. */
	sections: Map<string, ContentSection>;
	trailer: Segment[];
	templates: Templates;
	/** Values in the JSON that the Word file does not show. */
	unbound: Path[];
	/** Top-level keys of the JSON that have no section in the Word file. */
	missingSections: string[];
	/** Key order found in the Word file (see `orderContent`). */
	order: Map<string, string[]>;
};

// ---------------------------------------------------------------------------
// Text comparison
// ---------------------------------------------------------------------------

const normalise = (text: string) => text.replace(/\*\*/g, "").replace(/\s+/g, " ").trim();

/** Text the backend prints for a plain value. */
export function primitiveText(value: JsonPrimitive): string {
	if (value === null) return "";
	if (typeof value === "boolean") return value ? "True" : "False";
	return String(value);
}

const isPrimitiveArray = (value: JsonValue | undefined): value is JsonPrimitive[] =>
	Array.isArray(value) && value.every(isPrimitive);

const isRecordArray = (value: JsonValue | undefined): value is JsonObject[] =>
	Array.isArray(value) && value.length > 0 && value.every(isPlainObject);

function matchesText(value: JsonValue | undefined, text: string): boolean {
	const t = normalise(text);
	if (value === undefined) return false;
	if (typeof value === "number") return t === String(value) || (t !== "" && Number(t) === value);
	if (typeof value === "boolean") return t.toLowerCase() === String(value);
	if (value === null) return t === "" || t === "None";
	if (typeof value === "string") return normalise(value) === t;
	if (isPrimitiveArray(value)) return normalise(value.map(primitiveText).join(", ")) === t;
	return false;
}

/** The paragraphs a text value is printed as: one per blank-line-separated part. */
const paragraphsOf = (value: string) =>
	value
		.split(/\n\s*\n/)
		.map((part) => part.trim())
		.filter(Boolean);

const pathKey = (path: Path) => JSON.stringify(path);
const wildcardKey = (path: Path) => JSON.stringify(path.map((p) => (typeof p === "number" ? "*" : p)));

const valueAt = (root: JsonValue, path: Path): JsonValue | undefined => {
	let node: JsonValue | undefined = root;
	for (const key of path) {
		if (node === null || node === undefined || typeof node !== "object") return undefined;
		node = (node as Record<string | number, JsonValue>)[key as never];
	}
	return node;
};

const headingLevel = (block: DocBlock): number | null => {
	if (block.kind !== "paragraph") return null;
	const m = /^heading\s?(\d)$/i.exec(block.style.styleId);
	return m ? Number(m[1]) : null;
};

const isBullet = (block: DocBlock) => block.kind === "paragraph" && !!block.style.marker;

const isBlank = (block: DocBlock) => block.kind === "paragraph" && !block.text.trim() && !block.runs.some((r) => r.kind === "image");

// ---------------------------------------------------------------------------
// Binding
// ---------------------------------------------------------------------------

class Binder {
	private used = new Set<string>();
	private headings = new Set<string>();
	private order = new Map<string, string[]>();

	constructor(private content: DocContent) {}

	/** Records that `path` appears at this point of the Word file (for key order). */
	touch(path: Path) {
		for (let i = 1; i <= path.length; i++) {
			const key = path[i - 1];
			if (typeof key !== "string") continue;
			for (const parent of [pathKey(path.slice(0, i - 1)), wildcardKey(path.slice(0, i - 1))]) {
				const list = this.order.get(parent) ?? [];
				if (!list.includes(key)) list.push(key);
				this.order.set(parent, list);
			}
		}
	}

	use(path: Path) {
		this.used.add(pathKey(path));
		this.touch(path);
	}

	isUsed(path: Path) {
		return this.used.has(pathKey(path));
	}

	/** A heading shows this key (the value itself is still to be matched). */
	useHeading(path: Path) {
		this.headings.add(pathKey(path));
		this.touch(path);
	}

	hasHeading(path: Path) {
		return this.headings.has(pathKey(path));
	}

	value(path: Path) {
		return valueAt(this.content, path);
	}

	keyOrder() {
		return this.order;
	}

	/** All containers (objects and array elements) under `root`, breadth first. */
	*containers(root: Path): Generator<Path> {
		const queue: Path[] = [root];
		while (queue.length) {
			const path = queue.shift() as Path;
			const value = this.value(path);
			if (isPlainObject(value)) {
				yield path;
				for (const [k, v] of Object.entries(value)) if (v && typeof v === "object") queue.push([...path, k]);
			} else if (Array.isArray(value)) {
				value.forEach((v, i) => {
					if (v && typeof v === "object") queue.push([...path, i]);
				});
			}
		}
	}

	/** First key named `name` under `root` (breadth first) whose value passes `accept`. */
	findKey(root: Path, name: string, accept: (value: JsonValue, path: Path) => boolean): Path | null {
		const wanted = normalise(name).toLowerCase();
		for (const container of this.containers(root)) {
			const value = this.value(container);
			if (!isPlainObject(value)) continue;
			for (const [k, v] of Object.entries(value)) {
				const path = [...container, k];
				if (normalise(k).toLowerCase() === wanted && accept(v, path)) return path;
			}
		}
		return null;
	}

	/** First unused plain value (or comma-joined list) under `root` printed as `text`. */
	findLeaf(root: Path, text: string): { path: Path; joined: boolean } | null {
		const visit = (path: Path): { path: Path; joined: boolean } | null => {
			const value = this.value(path);
			if (value === undefined) return null;
			if (isPrimitive(value)) {
				return !this.isUsed(path) && matchesText(value, text) ? { path, joined: false } : null;
			}
			if (isPrimitiveArray(value)) {
				if (!this.isUsed(path) && value.length > 1 && matchesText(value, text)) return { path, joined: true };
				for (let i = 0; i < value.length; i++) {
					const hit = visit([...path, i]);
					if (hit) return hit;
				}
				return null;
			}
			const entries: [string | number, JsonValue][] = Array.isArray(value)
				? value.map((v, i) => [i, v])
				: Object.entries(value);
			for (const [k] of entries) {
				const hit = visit([...path, k]);
				if (hit) return hit;
			}
			return null;
		};
		return visit(root);
	}

	/**
	 * An unused text value the Word file prints as several paragraphs (the
	 * backend starts a new paragraph at every blank line), whose first paragraph
	 * shows `text`. Returns the value's path and its paragraphs.
	 */
	findMultiParagraph(root: Path, text: string): { path: Path; parts: string[] } | null {
		const t = normalise(text);
		if (!t) return null;
		const visit = (path: Path): { path: Path; parts: string[] } | null => {
			const value = this.value(path);
			if (typeof value === "string") {
				if (this.isUsed(path)) return null;
				const parts = paragraphsOf(value);
				return parts.length > 1 && normalise(parts[0]) === t ? { path, parts } : null;
			}
			if (!value || typeof value !== "object") return null;
			const entries: [string | number, JsonValue][] = Array.isArray(value)
				? value.map((v, i) => [i, v])
				: Object.entries(value);
			for (const [k] of entries) {
				const hit = visit([...path, k]);
				if (hit) return hit;
			}
			return null;
		};
		return visit(root);
	}

	/** "FR-001 - Catalogue Search": two plain fields of one record joined by a separator. */
	findComposite(root: Path, text: string): { element: Path; paths: [Path, Path]; separator: string } | null {
		const t = normalise(text);
		for (const container of this.containers(root)) {
			const value = this.value(container);
			if (!isPlainObject(value) || typeof container[container.length - 1] !== "number") continue;
			const fields = Object.entries(value).filter(([, v]) => typeof v === "string" || typeof v === "number");
			for (const [a, va] of fields) {
				for (const [b, vb] of fields) {
					if (a === b) continue;
					for (const separator of [" - ", ": ", " – ", " — "]) {
						if (normalise(`${primitiveText(va as JsonPrimitive)}${separator}${primitiveText(vb as JsonPrimitive)}`) === t) {
							const paths: [Path, Path] = [
								[...container, a],
								[...container, b],
							];
							if (paths.some((p) => this.isUsed(p))) continue;
							return { element: container, paths, separator };
						}
					}
				}
			}
		}
		return null;
	}
}

type SectionState = {
	root: Path;
	/** Where keys are looked up (the current subsection or record). */
	scope: Path;
	/** The value the next text is expected to show (after a heading or label). */
	target: Path | null;
	/** Next index of the list being read at `target`. */
	listIndex: number;
};

function bindTable(binder: Binder, table: DocTable, state: SectionState): Segment {
	const headerRows = table.rows.filter((r, i) => r.header && table.rows.slice(0, i).every((x) => x.header)).length;
	const cells: (CellBinding | null)[][] = table.rows.map((row) => row.cells.map(() => null));
	const cellText = (r: number, c: number) => table.rows[r]?.cells[c]?.text ?? "";

	const bindValue = (path: Path, r: number, c: number) => {
		const value = binder.value(path);
		if (binder.isUsed(path) || !matchesText(value, cellText(r, c))) return false;
		if (isPrimitive(value)) cells[r][c] = { kind: "leaf", path };
		else if (isPrimitiveArray(value)) cells[r][c] = { kind: "joined", path };
		else return false;
		binder.use(path);
		return true;
	};

	const absentAndBlank = (record: JsonObject, field: string, r: number, c: number) =>
		!(field in record) && !normalise(cellText(r, c));

	// A table with a header row: an array of records, one row each.
	if (headerRows > 0) {
		const columns = table.rows[headerRows - 1].cells.map((c) => normalise(c.text));
		const bodyRows = table.rows.length - headerRows;
		const candidates: Path[] = [];
		if (state.target && isRecordArray(binder.value(state.target))) candidates.push(state.target);
		for (const container of binder.containers(state.scope)) {
			const value = binder.value(container);
			if (!isPlainObject(value)) continue;
			for (const [k, v] of Object.entries(value)) {
				if (isRecordArray(v) && !binder.isUsed([...container, k])) candidates.push([...container, k]);
			}
		}
		if (state.scope.length > state.root.length) {
			for (const container of binder.containers(state.root)) {
				const value = binder.value(container);
				if (!isPlainObject(value)) continue;
				for (const [k, v] of Object.entries(value)) {
					if (isRecordArray(v) && !binder.isUsed([...container, k])) candidates.push([...container, k]);
				}
			}
		}

		for (const arrayPath of candidates) {
			const records = binder.value(arrayPath) as JsonObject[];
			const fields = new Map<string, string>();
			for (const record of records) for (const k of Object.keys(record)) fields.set(normalise(k).toLowerCase(), k);
			const mapped = columns.map((c) => fields.get(c.toLowerCase()) ?? null);
			if (mapped.filter(Boolean).length < Math.ceil(columns.length / 2)) continue;
			if (records.length !== bodyRows) continue;

			let ok = 0;
			let total = 0;
			for (let i = 0; i < bodyRows; i++) {
				mapped.forEach((field, c) => {
					if (!field) return;
					total++;
					if (matchesText(records[i][field], cellText(headerRows + i, c)) || absentAndBlank(records[i], field, headerRows + i, c)) ok++;
				});
			}
			if (total === 0 || ok / total < 0.8) continue;

			binder.use(arrayPath);
			mapped.forEach((field, c) => {
				if (field) cells[headerRows - 1][c] = { kind: "field", arrayPath, field };
			});
			for (let i = 0; i < bodyRows; i++) {
				mapped.forEach((field, c) => {
					if (!field) return;
					// A record without this field is printed as an empty cell; editing it adds the field.
					if (absentAndBlank(records[i], field, headerRows + i, c)) cells[headerRows + i][c] = { kind: "leaf", path: [...arrayPath, i, field] };
					else bindValue([...arrayPath, i, field], headerRows + i, c);
				});
			}
			// Column order (and the order of every record's fields) as printed.
			mapped.forEach((field) => field && binder.touch([...arrayPath, 0, field]));
			const fullyBound =
				headerRows === 1 &&
				mapped.every(Boolean) &&
				table.rows.slice(headerRows).every((row, i) => row.cells.every((_, c) => cells[headerRows + i][c] !== null));
			if (fullyBound) {
				return { kind: "records", block: table, path: arrayPath, columns: mapped as string[], headerRows };
			}
			return { kind: "table", block: table, cells };
		}

		// Two columns over an object of plain values ("Term | Definition").
		if (columns.length === 2) {
			const objects: Path[] = [];
			if (state.target && isPlainObject(binder.value(state.target))) objects.push(state.target);
			objects.push(...binder.containers(state.scope));
			for (const objectPath of objects) {
				const value = binder.value(objectPath);
				if (!isPlainObject(value) || typeof objectPath[objectPath.length - 1] === "number") continue;
				let bound = 0;
				for (let r = headerRows; r < table.rows.length; r++) {
					const key = Object.keys(value).find((k) => normalise(k) === normalise(cellText(r, 0)));
					if (key && bindValue([...objectPath, key], r, 1)) {
						cells[r][0] = { kind: "key", path: [...objectPath, key] };
						bound++;
					}
				}
				if (bound > 0) return { kind: "table", block: table, cells };
			}
		}
	}

	// Label | value rows over an object (e.g. Document Control, Purpose / Scope).
	for (let r = headerRows; r < table.rows.length; r++) {
		const row = table.rows[r];
		if (row.cells.length < 2) continue;
		const label = cellText(r, 0);
		const objects: Path[] = [];
		if (state.target && isPlainObject(binder.value(state.target))) objects.push(state.target);
		objects.push(state.scope);
		let done = false;
		for (const objectPath of objects) {
			const path = binder.findKey(objectPath, label, (v, p) => !binder.isUsed(p) && matchesText(v, cellText(r, 1)));
			if (path && bindValue(path, r, 1)) {
				cells[r][0] = { kind: "key", path };
				done = true;
				break;
			}
		}
		if (!done) {
			const path = binder.findKey(state.root, label, (v, p) => !binder.isUsed(p) && matchesText(v, cellText(r, 1)));
			if (path && bindValue(path, r, 1)) cells[r][0] = { kind: "key", path };
		}
	}
	return { kind: "table", block: table, cells };
}

function bindSectionBlocks(binder: Binder, blocks: DocBlock[], root: Path): Segment[] {
	const segments: Segment[] = [];
	const state: SectionState = { root, scope: root, target: root, listIndex: 0 };

	const setTarget = (path: Path | null) => {
		state.target = path;
		state.listIndex = 0;
	};

	/**
	 * A text value printed as several paragraphs starting at blocks[index]: binds
	 * it to the first paragraph (which shows the whole value) and returns how many
	 * blocks it covers, or 0 when it is not such a value.
	 */
	const bindMultiParagraph = (index: number): number => {
		const block = blocks[index];
		if (block.kind !== "paragraph") return 0;
		const candidates: Path[] = [];
		const hit = binder.findMultiParagraph(state.scope, block.text) ?? binder.findMultiParagraph(state.root, block.text);
		if (state.target && typeof binder.value(state.target) === "string") candidates.push(state.target);
		if (hit) candidates.push(hit.path);
		for (const path of candidates) {
			const value = binder.value(path);
			if (typeof value !== "string" || binder.isUsed(path)) continue;
			const parts = paragraphsOf(value);
			if (parts.length < 2 || normalise(parts[0]) !== normalise(block.text)) continue;
			let next = index + 1;
			let matched = 1;
			while (matched < parts.length && next < blocks.length) {
				const b = blocks[next];
				if (isBlank(b)) {
					next++;
					continue;
				}
				if (b.kind !== "paragraph" || headingLevel(b) || isBullet(b) || normalise(b.text) !== normalise(parts[matched])) break;
				matched++;
				next++;
			}
			if (matched < parts.length) continue;
			binder.use(path);
			segments.push({ kind: "paragraph", block, path });
			setTarget(null);
			return next - index;
		}
		return 0;
	};

	for (let index = 0; index < blocks.length; index++) {
		const block = blocks[index];
		if (block.kind === "table") {
			segments.push(bindTable(binder, block, state));
			continue;
		}

		const level = headingLevel(block);
		if (level && level >= 2) {
			const m = /^(\d+(?:\.\d+)+)\.?\s+(.+)$/.exec(block.text.trim());
			const name = m ? m[2] : block.text.trim();
			const path = binder.findKey(state.root, name, (v, p) => !binder.hasHeading(p) && !binder.isUsed(p) && v !== null && typeof v === "object");
			if (path) {
				binder.useHeading(path);
				segments.push({ kind: "heading", block, path, level: 2, numbered: !!m });
				state.scope = isPlainObject(binder.value(path)) ? path : state.root;
				setTarget(path);
				continue;
			}
			const composite = binder.findComposite(state.root, block.text);
			if (composite) {
				composite.paths.forEach((p) => binder.use(p));
				segments.push({ kind: "composite", block, paths: composite.paths, separator: composite.separator });
				state.scope = composite.element;
				setTarget(composite.element);
				continue;
			}
			segments.push({ kind: "static", block });
			setTarget(null);
			continue;
		}

		if (isBlank(block) || block.pageBreak) {
			segments.push({ kind: "static", block });
			continue;
		}

		if (isBullet(block)) {
			const target = state.target ? binder.value(state.target) : undefined;
			if (state.target && isPrimitiveArray(target)) {
				const itemPath = [...state.target, state.listIndex];
				if (!binder.isUsed(itemPath) && matchesText(target[state.listIndex], block.text)) {
					binder.use(itemPath);
					state.listIndex++;
					const last = segments[segments.length - 1];
					if (state.listIndex === 1) {
						segments.push({ kind: "list", template: block, path: state.target });
						binder.use(state.target);
					} else if (last?.kind !== "list") {
						segments.push({ kind: "paragraph", block, path: itemPath });
					}
					continue;
				}
			}
			// Not the expected list: look for the item anywhere in this part of the document.
			const hit = binder.findLeaf(state.scope, block.text) ?? binder.findLeaf(state.root, block.text);
			if (hit && !hit.joined) {
				const parent = hit.path.slice(0, -1);
				const index = hit.path[hit.path.length - 1];
				if (index === 0 && isPrimitiveArray(binder.value(parent)) && !binder.isUsed(parent)) {
					binder.use(parent);
					binder.use(hit.path);
					setTarget(parent);
					state.listIndex = 1;
					segments.push({ kind: "list", template: block, path: parent });
				} else {
					binder.use(hit.path);
					segments.push({ kind: "paragraph", block, path: hit.path });
				}
				continue;
			}
			segments.push({ kind: "static", block });
			continue;
		}

		// "Error Handling:" style labels introduce the value that follows.
		const label = /^(.+?):$/.exec(block.text.trim());
		if (label) {
			const path =
				binder.findKey(state.scope, label[1], (_v, p) => !binder.isUsed(p)) ??
				binder.findKey(state.root, label[1], (_v, p) => !binder.isUsed(p));
			if (path) {
				binder.touch(path);
				segments.push({ kind: "label", block, path });
				setTarget(path);
				continue;
			}
		}

		// A paragraph: the expected value, or a value found in this section.
		const covered = bindMultiParagraph(index);
		if (covered) {
			index += covered - 1;
			continue;
		}
		if (state.target && !binder.isUsed(state.target) && isPrimitive(binder.value(state.target)) && matchesText(binder.value(state.target), block.text)) {
			binder.use(state.target);
			segments.push({ kind: "paragraph", block, path: state.target });
			setTarget(null);
			continue;
		}
		const hit = binder.findLeaf(state.scope, block.text) ?? binder.findLeaf(state.root, block.text);
		if (hit && !hit.joined) {
			binder.use(hit.path);
			segments.push({ kind: "paragraph", block, path: hit.path });
			continue;
		}
		segments.push({ kind: "static", block });
	}

	// Merge list items that were bound one by one into the list segment before them.
	return segments.filter((segment, i) => {
		if (segment.kind !== "paragraph") return true;
		const prev = segments.slice(0, i).reverse().find((s) => s.kind !== "paragraph" || !isBullet(s.block));
		return !(prev?.kind === "list" && pathKey(segment.path.slice(0, -1)) === pathKey(prev.path) && isBullet(segment.block));
	});
}

/** Everything in the JSON that the editor cannot show (values only). */
function collectUnbound(content: DocContent, sections: Map<string, ContentSection>, binder: Binder): Path[] {
	const covered = new Set<string>();
	const coveredPrefixes: string[] = [];
	for (const section of sections.values()) {
		for (const s of section.segments) {
			if (s.kind === "list" || s.kind === "records") coveredPrefixes.push(pathKey(s.path).slice(0, -1));
			if (s.kind === "paragraph") covered.add(pathKey(s.path));
			if (s.kind === "composite") s.paths.forEach((p) => covered.add(pathKey(p)));
			if (s.kind === "table") {
				for (const row of s.cells) {
					for (const cell of row) if (cell && (cell.kind === "leaf" || cell.kind === "joined")) covered.add(pathKey(cell.path));
				}
			}
		}
	}
	const out: Path[] = [];
	const visit = (path: Path, value: JsonValue) => {
		const key = pathKey(path);
		if (covered.has(key) || coveredPrefixes.some((p) => key.startsWith(`${p},`))) return;
		if (isPrimitive(value)) {
			// Empty values are not printed.
			if (primitiveText(value) !== "" && !binder.isUsed(path)) out.push(path);
			return;
		}
		if (Array.isArray(value)) value.forEach((v, i) => visit([...path, i], v));
		else Object.entries(value).forEach(([k, v]) => visit([...path, k], v));
	};
	for (const [key, value] of Object.entries(content)) {
		if (sections.has(key)) visit([key], value);
	}
	return out;
}

const firstOf = (blocks: DocBlock[], test: (b: DocBlock) => boolean) =>
	(blocks.find(test) as DocParagraph | undefined) ?? null;

/** Row labels the backend uses for project details on the cover and sign-off pages. */
const PROJECT_LABELS: [RegExp, ProjectField][] = [
	[/^client( name| representative)?$/i, "clientName"],
	[/^project manager$/i, "projectManager"],
	[/^product owner$/i, "productOwner"],
	[/^business analysts?$/i, "businessAnalysts"],
	[/^project( name)?$/i, "projectName"],
];

/** Cover page and sign-off: text taken from the project details becomes editable. */
function bindProjectBlock(block: DocBlock, project: ProjectFields): Segment {
	if (block.kind === "paragraph") {
		const name = project.projectName;
		if (name && !headingLevel(block) && normalise(block.text) === normalise(name)) {
			return { kind: "project", block, field: "projectName" };
		}
		return { kind: "static", block };
	}
	let any = false;
	const cells: (CellBinding | null)[][] = block.rows.map((row) => {
		const label = normalise(row.cells[0]?.text ?? "");
		const field = PROJECT_LABELS.find(([re]) => re.test(label))?.[1];
		return row.cells.map((cell, c) => {
			const value = field ? project[field] : undefined;
			if (c === 0 || !field || !value || normalise(cell.text) !== normalise(value)) return null;
			any = true;
			return { kind: "project", field } as CellBinding;
		});
	});
	return any ? { kind: "table", block, cells } : { kind: "static", block };
}

export function bindDocument(docx: DocxDocument, content: DocContent, project: ProjectFields = {}): BoundDocument {
	const binder = new Binder(content);
	const topKeys = Object.keys(content);
	const keyOfHeading = (block: DocBlock): { key: string; numbered: boolean } | null => {
		if (headingLevel(block) !== 1 || block.kind !== "paragraph") return null;
		const text = block.text.trim();
		const m = /^(\d+)\.\s+(.+)$/.exec(text);
		const name = normalise(m ? m[2] : text);
		const key = topKeys.find((k) => normalise(k) === name);
		return key ? { key, numbered: !!m } : null;
	};

	const body = docx.body;
	const preamble: Segment[] = [];
	const trailer: Segment[] = [];
	const sections = new Map<string, ContentSection>();

	// Table of contents: entries after a "Contents" heading, rebuilt from the headings.
	// It may sit before the first section or between sections (the backend prints
	// Revision History and Review and Sign-off, which are content keys, before it).
	let tocDone = false;
	const staticRegion = (blocks: DocBlock[]): Segment[] => {
		const out: Segment[] = [];
		for (let p = 0; p < blocks.length; p++) {
			const block = blocks[p];
			if (!tocDone && headingLevel(block) === 1 && /^(table of )?contents$/i.test(block.kind === "paragraph" ? block.text.trim() : "")) {
				out.push({ kind: "static", block });
				let q = p + 1;
				const entries: DocParagraph[] = [];
				while (q < blocks.length) {
					const b = blocks[q];
					if (b.kind !== "paragraph" || headingLevel(b) || b.pageBreak || isBlank(b)) break;
					entries.push(b);
					q++;
				}
				if (entries.length) {
					const level1 = entries.find((e) => e.style.leftPt === 0) ?? entries[0];
					const level2 = entries.find((e) => e.style.leftPt > 0) ?? null;
					out.push({ kind: "toc", level1, level2 });
					tocDone = true;
					p = q - 1;
				}
				continue;
			}
			out.push(bindProjectBlock(block, project));
		}
		return out;
	};

	const nextLevel1 = (from: number) => {
		let end = from + 1;
		while (end < body.length && headingLevel(body[end]) !== 1) end++;
		return end;
	};

	let i = 0;
	while (i < body.length && !keyOfHeading(body[i])) i++;
	preamble.push(...staticRegion(body.slice(0, i)));
	let lastSection: ContentSection | null = null;

	while (i < body.length) {
		const heading = keyOfHeading(body[i]);
		if (!heading || sections.has(heading.key)) {
			// A top-level part that is not a content section (e.g. "Contents").
			// When content sections follow, it stays in place after the previous
			// section; otherwise it starts the trailer (e.g. appendix diagrams).
			const end = nextLevel1(i);
			const moreSections = body.slice(end).some((b) => {
				const h = keyOfHeading(b);
				return !!h && !sections.has(h.key);
			});
			if (!moreSections || !lastSection) break;
			lastSection.segments.push(...staticRegion(body.slice(i, end)));
			i = end;
			continue;
		}
		const end = nextLevel1(i);
		const blocks = body.slice(i + 1, end);
		binder.useHeading([heading.key]);
		const segments: Segment[] = [
			{ kind: "heading", block: body[i] as DocParagraph, path: [heading.key], level: 1, numbered: heading.numbered },
			...bindSectionBlocks(binder, blocks, [heading.key]),
		];
		lastSection = { key: heading.key, segments, numbered: heading.numbered };
		sections.set(heading.key, lastSection);
		i = end;
	}

	// Page breaks and blank lines at the end of the last section belong to what follows.
	const sectionList = [...sections.values()];
	const last = sectionList[sectionList.length - 1];
	if (last && i < body.length) {
		const moved: Segment[] = [];
		while (last.segments.length > 1) {
			const tail = last.segments[last.segments.length - 1];
			if (tail.kind !== "static" || !(isBlank(tail.block) || (tail.block.kind === "paragraph" && tail.block.pageBreak))) break;
			moved.unshift(last.segments.pop() as Segment);
		}
		trailer.push(...moved);
	}
	for (const block of body.slice(i)) trailer.push({ kind: "static", block });


	const contentBlocks = sectionList.flatMap((s) => s.segments);
	const templates: Templates = {
		heading1:
			(contentBlocks.find((s) => s.kind === "heading" && s.level === 1 && s.numbered) as { block: DocParagraph } | undefined)
				?.block ?? null,
		paragraph:
			(contentBlocks.find((s) => s.kind === "paragraph" && !s.block.style.marker && !headingLevel(s.block)) as
				| { block: DocParagraph }
				| undefined)?.block ??
			// No plain paragraph in the content: a blank Normal paragraph between sections.
			(contentBlocks.find(
				(s) => s.kind === "static" && s.block.kind === "paragraph" && !headingLevel(s.block) && !s.block.style.marker && !s.block.pageBreak,
			) as { block: DocParagraph } | undefined)?.block ??
			null,
		bullet:
			(contentBlocks.find((s) => s.kind === "list") as { template: DocParagraph } | undefined)?.template ??
			firstOf(body, (b) => isBullet(b)),
	};

	// Top-level order: sections as printed.
	for (const key of sections.keys()) binder.touch([key]);

	return {
		docx,
		preamble,
		sections,
		trailer,
		templates,
		unbound: collectUnbound(content, sections, binder),
		missingSections: topKeys.filter((k) => !sections.has(k)),
		order: binder.keyOrder(),
	};
}

// ---------------------------------------------------------------------------
// Key order
// ---------------------------------------------------------------------------

/**
 * The content with every object's keys in the order the Word file prints
 * them. GET returns keys sorted alphabetically; sending that order back with
 * PUT would make the saved document (and the next Word file) alphabetical.
 * Keys the Word file does not show keep their place after the printed ones.
 */
export function orderContent(content: DocContent, order: Map<string, string[]>): DocContent {
	const visit = (value: JsonValue, path: Path): JsonValue => {
		if (Array.isArray(value)) return value.map((v, i) => visit(v, [...path, i]));
		if (!isPlainObject(value)) return value;
		const ranked = order.get(pathKey(path)) ?? order.get(wildcardKey(path)) ?? [];
		const keys = Object.keys(value);
		const sorted = [...ranked.filter((k) => keys.includes(k)), ...keys.filter((k) => !ranked.includes(k))];
		return Object.fromEntries(sorted.map((k) => [k, visit(value[k], [...path, k])]));
	};
	return visit(content, []) as DocContent;
}

// ---------------------------------------------------------------------------
// Numbering and table of contents
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Renamed keys
//
// Bindings keep the paths found in the Word file. When the user renames a
// heading, label or column, the rename is recorded against the original path
// and `resolvePath` translates original paths to the current content.
// ---------------------------------------------------------------------------

/** pathKey (or wildcardKey for record fields) of an original key path → current key. */
export type Renames = Record<string, string>;

export function resolvePath(path: Path, renames: Renames): Path {
	return path.map((segment, i) => {
		if (typeof segment !== "string") return segment;
		const original = path.slice(0, i + 1);
		return renames[pathKey(original)] ?? renames[wildcardKey(original)] ?? segment;
	});
}

/** The Word-file section shown for each current top-level key. */
export function sectionsByCurrentKey(bound: BoundDocument, renames: Renames) {
	const out = new Map<string, ContentSection>();
	for (const [key, section] of bound.sections) out.set(resolvePath([key], renames)[0] as string, section);
	return out;
}

export type HeadingNumbers = {
	/** Current top-level key → "3" (numbered sections only). */
	sections: Map<string, string>;
	/** pathKey of an original subsection path → "3.2". */
	subsections: Map<string, string>;
};

export function numberHeadings(bound: BoundDocument, content: DocContent, renames: Renames): HeadingNumbers {
	const sections = new Map<string, string>();
	const subsections = new Map<string, string>();
	const byKey = sectionsByCurrentKey(bound, renames);
	let n = 0;
	for (const key of Object.keys(content)) {
		const section = byKey.get(key);
		if (section && !section.numbered) continue;
		const number = String(++n);
		sections.set(key, number);
		let m = 0;
		for (const s of section?.segments ?? []) {
			if (s.kind === "heading" && s.level === 2 && s.numbered && valueAt(content, resolvePath(s.path, renames)) !== undefined) {
				subsections.set(pathKey(s.path), `${number}.${++m}`);
			}
		}
	}
	return { sections, subsections };
}

export function tableOfContents(bound: BoundDocument, content: DocContent, renames: Renames, numbers: HeadingNumbers) {
	const entries: { level: 1 | 2; text: string }[] = [];
	const byKey = sectionsByCurrentKey(bound, renames);
	for (const key of Object.keys(content)) {
		const number = numbers.sections.get(key);
		if (!number) continue;
		entries.push({ level: 1, text: `${number}. ${key}` });
		for (const s of byKey.get(key)?.segments ?? []) {
			const sub = s.kind === "heading" && s.level === 2 ? numbers.subsections.get(pathKey(s.path)) : undefined;
			if (sub && s.kind === "heading") {
				const current = resolvePath(s.path, renames);
				entries.push({ level: 2, text: `${sub} ${current[current.length - 1]}` });
			}
		}
	}
	return entries;
}

export { pathKey, wildcardKey, valueAt };
