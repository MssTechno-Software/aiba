/*
 * Structured document content (BRD, SRS) as stored by the backend.
 *
 * GET /documentation/edit/{type}/{id} returns the document as JSON: an object
 * whose keys are section titles. Values are paragraphs (strings), bullet
 * lists (string arrays), tables / requirement records (arrays of objects) and
 * subsections (objects). The backend's Word export renders exactly this
 * structure, and PUT expects the same structure back, so the viewer and editor
 * work on the JSON itself instead of converting it to HTML or plain text.
 *
 * The Word export renders **double asterisks** as bold; nothing else in the
 * strings is interpreted.
 */

export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };
export type JsonObject = { [key: string]: JsonValue };
export type DocContent = JsonObject;
export type Path = (string | number)[];

/** Rendered as a metadata block, and not numbered (matches the Word export). */
export const DOCUMENT_CONTROL_KEY = "Document Control";

export const isPlainObject = (value: unknown): value is JsonObject =>
	!!value && typeof value === "object" && !Array.isArray(value);

export const isPrimitive = (value: unknown): value is JsonPrimitive =>
	value === null || ["string", "number", "boolean"].includes(typeof value);

/** A table needs a small number of columns whose cells are all plain values. */
const MAX_TABLE_COLUMNS = 5;

export type ArrayShape =
	| { kind: "list" } // bullet list of plain values (also used for empty arrays)
	| { kind: "table"; columns: string[] } // rows of plain values
	| { kind: "records"; fields: string[] } // requirement cards (many or nested fields)
	| { kind: "mixed" };

export function columnsOf(rows: JsonObject[]): string[] {
	const columns: string[] = [];
	for (const row of rows) {
		for (const key of Object.keys(row)) if (!columns.includes(key)) columns.push(key);
	}
	return columns;
}

export function classifyArray(value: JsonValue[]): ArrayShape {
	if (value.length === 0 || value.every(isPrimitive)) return { kind: "list" };
	if (value.every(isPlainObject)) {
		const rows = value as JsonObject[];
		const columns = columnsOf(rows);
		const allPlain = rows.every((row) => Object.values(row).every(isPrimitive));
		return allPlain && columns.length <= MAX_TABLE_COLUMNS
			? { kind: "table", columns }
			: { kind: "records", fields: columns };
	}
	return { kind: "mixed" };
}

/** An object whose values are all short plain values reads best as a key/value grid. */
export function isKeyValueObject(value: JsonObject): boolean {
	const entries = Object.values(value);
	return (
		entries.length > 0 &&
		entries.every((v) => isPrimitive(v) && String(v ?? "").length <= 160)
	);
}

export const toText = (value: JsonPrimitive): string =>
	value === null || value === undefined ? "" : String(value);

/** Converts edited text back to the original value's type (numbers stay numbers). */
export function fromText(text: string, original: JsonPrimitive): JsonPrimitive {
	if (typeof original === "number") {
		const n = Number(text);
		return text.trim() !== "" && !Number.isNaN(n) ? n : text;
	}
	if (typeof original === "boolean") {
		if (/^(true|yes)$/i.test(text.trim())) return true;
		if (/^(false|no)$/i.test(text.trim())) return false;
		return text;
	}
	return text;
}

// ---------------------------------------------------------------------------
// Immutable updates by path
// ---------------------------------------------------------------------------

export function getIn(root: JsonValue, path: Path): JsonValue | undefined {
	let node: JsonValue | undefined = root;
	for (const key of path) {
		if (node === null || node === undefined || typeof node !== "object") return undefined;
		node = (node as Record<string | number, JsonValue>)[key as never];
	}
	return node;
}

export function setIn(root: JsonValue, path: Path, value: JsonValue): JsonValue {
	if (path.length === 0) return value;
	const [head, ...rest] = path;
	if (Array.isArray(root)) {
		const copy = root.slice();
		copy[head as number] = setIn(copy[head as number], rest, value);
		return copy;
	}
	const obj = (isPlainObject(root) ? root : {}) as JsonObject;
	return { ...obj, [head]: setIn(obj[head as string], rest, value) };
}

export function updateArray(
	root: JsonValue,
	path: Path,
	update: (items: JsonValue[]) => JsonValue[],
): JsonValue {
	const current = getIn(root, path);
	return setIn(root, path, update(Array.isArray(current) ? current : []));
}

export const insertAt = <T>(items: T[], index: number, item: T): T[] => [
	...items.slice(0, index),
	item,
	...items.slice(index),
];

export const removeAt = <T>(items: T[], index: number): T[] =>
	items.filter((_, i) => i !== index);

export function move<T>(items: T[], from: number, to: number): T[] {
	if (to < 0 || to >= items.length) return items;
	const copy = items.slice();
	const [item] = copy.splice(from, 1);
	copy.splice(to, 0, item);
	return copy;
}

/** Renames an object key in place, keeping the key order. */
export function renameKey(obj: JsonObject, from: string, to: string): JsonObject {
	return Object.fromEntries(
		Object.entries(obj).map(([key, value]) => [key === from ? to : key, value]),
	);
}

/** An empty value with the same shape, used for "add row" / "add requirement". */
export function emptyLike(value: JsonValue): JsonValue {
	if (Array.isArray(value)) return [];
	if (isPlainObject(value)) {
		return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, emptyLike(v)]));
	}
	if (typeof value === "number") return "";
	return "";
}

// ---------------------------------------------------------------------------
// Outline, ids, validation
// ---------------------------------------------------------------------------

export function sectionId(prefix: string, path: Path): string {
	return `${prefix}-${path
		.map((part) => String(part).toLowerCase().replace(/[^a-z0-9]+/g, "-"))
		.join("--")}`.replace(/-+$/g, "");
}

export type OutlineItem = {
	id: string;
	title: string;
	number?: string;
	children: OutlineItem[];
};

/** Section numbers in stored order; Document Control is not numbered. */
export function numberSections(content: DocContent): Record<string, string> {
	const numbers: Record<string, string> = {};
	let n = 0;
	for (const key of Object.keys(content)) {
		if (key !== DOCUMENT_CONTROL_KEY) numbers[key] = String(++n);
	}
	return numbers;
}

export function buildOutline(content: DocContent, idPrefix: string): OutlineItem[] {
	const numbers = numberSections(content);
	return Object.entries(content).map(([key, value]) => {
		const children: OutlineItem[] =
			isPlainObject(value) && key !== DOCUMENT_CONTROL_KEY && !isKeyValueObject(value)
				? Object.keys(value).map((child, i) => ({
						id: sectionId(idPrefix, [key, child]),
						title: child,
						number: numbers[key] ? `${numbers[key]}.${i + 1}` : undefined,
						children: [],
					}))
				: [];
		return { id: sectionId(idPrefix, [key]), title: key, number: numbers[key], children };
	});
}

/** Returns a user-facing problem with the content, or null when it can be saved. */
export function validateContent(content: DocContent): string | null {
	const keys = Object.keys(content);
	if (keys.length === 0) return "The document has no sections. Add at least one section before saving.";
	if (keys.some((key) => !key.trim())) return "Every section needs a heading. Fill in the empty section heading.";
	const normalised = keys.map((key) => key.trim().toLowerCase());
	if (new Set(normalised).size !== normalised.length) {
		return "Two sections have the same heading. Give each section a different heading.";
	}
	return null;
}

export const contentEquals = (a: JsonValue, b: JsonValue) => JSON.stringify(a) === JSON.stringify(b);

/** Splits "**bold**" markup into segments for rendering. */
export function parseBold(text: string): { text: string; bold: boolean }[] {
	const parts: { text: string; bold: boolean }[] = [];
	const pattern = /\*\*(.+?)\*\*/gs;
	let last = 0;
	for (const match of text.matchAll(pattern)) {
		const index = match.index ?? 0;
		if (index > last) parts.push({ text: text.slice(last, index), bold: false });
		parts.push({ text: match[1], bold: true });
		last = index + match[0].length;
	}
	if (last < text.length) parts.push({ text: text.slice(last), bold: false });
	return parts;
}
