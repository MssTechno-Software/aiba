import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";

import { cn } from "~/lib/utils";
import {
	emptyLike,
	fromText,
	getIn,
	insertAt,
	isPlainObject,
	isPrimitive,
	removeAt,
	renameKey,
	setIn,
	type DocContent,
	type JsonPrimitive,
	type JsonValue,
	type Path,
} from "~/lib/document-content";
import {
	numberHeadings,
	pathKey,
	primitiveText,
	resolvePath,
	tableOfContents,
	wildcardKey,
	type BoundDocument,
	type CellBinding,
	type ProjectField,
	type ProjectFields,
	type Renames,
	type Segment,
} from "~/lib/docx/bind";
import type { DocParagraph, DocRow, DocTable, ParaStyle, Run, RunStyle } from "~/lib/docx/parse";
import { EditableText, type EnterMode } from "./EditableText";
import { NEW_SECTION_PREFIX, sectionDomId, sectionIdMap } from "./wordHelpers";
import {
	PX_PER_PT,
	borderCss,
	cellBorders,
	markerCss,
	paragraphBorderCss,
	paragraphCss,
	runCss,
} from "./wordStyles";

/*
 * The generated Word document, page by page, edited in place.
 *
 * Layout and formatting come from the Word file itself (see ~/lib/docx/parse);
 * the text comes from the document content (the JSON the backend stores), so
 * what is typed here is exactly what PUT saves. Parts of the Word file the
 * backend builds from elsewhere (revision history, sign-off roles, captions,
 * diagrams) are shown read-only.
 */

export type WordEditorState = {
	content: DocContent;
	/** Renamed headings, labels and columns (see `resolvePath`). */
	renames: Renames;
	/** Project details shown on the cover and sign-off pages. */
	project: ProjectFields;
	/** Ids of sections added in the editor, in creation order. */
	added: string[];
};

type Change = (updater: (state: WordEditorState) => WordEditorState, group?: string) => void;

type WordDocumentProps = {
	bound: BoundDocument;
	state: WordEditorState;
	/** Project details as printed in the Word file. */
	printedProject: ProjectFields;
	editable: boolean;
	onChange: Change;
};

const PAGE_GAP_PX = 24;

const LOCKED_HINT = "Created by RAISE when the Word file is built from the project, so it can't be edited here.";
const TOC_HINT = "The table of contents follows the section headings.";

// ---------------------------------------------------------------------------
// Static rendering
// ---------------------------------------------------------------------------

function RunsView({ runs, page }: { runs: Run[]; page?: { number: number; count: number } }) {
	return (
		<>
			{runs.map((run, i) => {
				if (run.kind === "image") {
					return (
						<img
							key={i}
							src={run.src}
							alt={run.name}
							draggable={false}
							style={{ display: "inline-block", width: `${run.widthPt}pt`, height: `${run.heightPt}pt`, maxWidth: "100%", verticalAlign: "bottom" }}
						/>
					);
				}
				if (run.kind === "field") {
					const value = run.field === "PAGE" ? page?.number : page?.count;
					return (
						<span key={i} style={runCss(run.style)}>
							{value ?? ""}
						</span>
					);
				}
				return (
					<span key={i} style={runCss(run.style)}>
						{run.text}
					</span>
				);
			})}
		</>
	);
}

type ParagraphProps = {
	paragraph: DocParagraph;
	/** Paragraph style ids around it (for contextual spacing). */
	prevStyle?: string;
	nextStyle?: string;
	/** Part of the page flow (measured for pagination). Paragraphs in table cells are not. */
	flow?: boolean;
	children?: ReactNode;
	controls?: ReactNode;
	locked?: string;
	style?: ParaStyle;
	className?: string;
	/** DOM id (outline navigation). */
	id?: string;
};

function ParagraphView({ paragraph, prevStyle, nextStyle, flow, children, controls, locked, style: override, className, id }: ParagraphProps) {
	const style = override ?? paragraph.style;
	const border = paragraphBorderCss(style);
	const hasText = paragraph.runs.some((r) => r.kind === "text" && r.text.trim()) || !!children;
	const css = paragraphCss(
		style,
		{ prevSame: prevStyle === style.styleId, nextSame: nextStyle === style.styleId },
		hasText ? paragraph.textStyle.sizePt : undefined,
	);
	const body = (
		<>
			{style.marker && (
				<span aria-hidden style={markerCss(style)}>
					{style.marker.text}
				</span>
			)}
			{children ?? (paragraph.runs.length ? <RunsView runs={paragraph.runs} /> : <br />)}
		</>
	);
	return (
		<div
			id={id}
			data-flow={flow ? "p" : undefined}
			data-mt={flow ? String(css.marginTop) : undefined}
			data-break-before={flow && style.pageBreakBefore ? "1" : undefined}
			data-break-after={flow && paragraph.pageBreak ? "1" : undefined}
			data-keep-next={flow && style.keepNext ? "1" : undefined}
			title={locked}
			className={cn("group/para", locked && "wd-locked", className)}
			style={css}
		>
			{controls}
			{border ? <div style={border}>{body}</div> : body}
		</div>
	);
}

/** Column widths of a table, in points. */
function columnWidths(table: DocTable): number[] {
	const row = table.rows[0];
	if (row && row.cells.every((c) => c.widthPt) && row.cells.every((c) => c.gridSpan === 1)) {
		return row.cells.map((c) => c.widthPt as number);
	}
	return table.gridPt.length ? table.gridPt : row?.cells.map(() => 468 / row.cells.length) ?? [];
}

type RowSpec = {
	key: string;
	row: DocRow;
	cells: ReactNode[];
	/** Read-only copy of a header row, repeated at the top of following pages. */
	repeatCells?: ReactNode[];
	controls?: ReactNode;
};

function TableView({ table, rows, flow = true }: { table: DocTable; rows: RowSpec[]; flow?: boolean }) {
	const widths = columnWidths(table);
	const total = widths.reduce((a, b) => a + b, 0);
	const m = table.cellMarginPt;
	// Header rows (Word: "repeat as header row") are repeated when the table continues on a new page.
	let headerCount = 0;
	while (headerCount < rows.length && rows[headerCount].row.header) headerCount++;
	const cellStyle = (r: number, c: number, cell: DocRow["cells"][number], lastRow: boolean, lastCol: boolean) => {
		const b = cellBorders(table, r, c, lastRow, lastCol);
		return {
			position: c === 0 ? ("relative" as const) : undefined,
			verticalAlign: cell.vAlign === "center" ? "middle" : cell.vAlign,
			background: cell.fill,
			padding: `${m.top}pt ${m.right}pt ${m.bottom}pt ${m.left}pt`,
			borderTop: b.top,
			borderLeft: b.left,
			borderRight: b.right,
			borderBottom: b.bottom,
			overflowWrap: "anywhere" as const,
		};
	};
	return (
		<div
			data-table
			style={{
				display: "flex",
				justifyContent: table.align === "center" ? "center" : table.align === "right" ? "flex-end" : "flex-start",
				["--wd-page-end" as string]: borderCss(table.borders.insideH ?? table.borders.bottom) ?? "none",
			}}
		>
			<table style={{ borderCollapse: "separate", borderSpacing: 0, tableLayout: "fixed", width: `${total}pt` }}>
				<colgroup>
					{widths.map((w, i) => (
						<col key={i} style={{ width: `${w}pt` }} />
					))}
				</colgroup>
				<tbody>
					{rows.map((spec, r) => (
						<Fragment key={spec.key}>
							{flow && r > 0 && (
								<tr data-spacer aria-hidden>
									<td colSpan={widths.length} style={{ padding: 0, border: "none", height: 0, lineHeight: 0, fontSize: 0 }} />
								</tr>
							)}
							{flow &&
								r >= Math.max(1, headerCount) &&
								rows.slice(0, headerCount).map((header, h) => (
									<tr key={`repeat-${h}`} data-repeat aria-hidden style={{ display: "none" }}>
										{header.row.cells.map((cell, c) => (
											<td key={c} colSpan={cell.gridSpan > 1 ? cell.gridSpan : undefined} style={cellStyle(h, c, cell, false, c === header.row.cells.length - 1)}>
												{(header.repeatCells ?? header.cells)[c]}
											</td>
										))}
									</tr>
								))}
							<tr data-flow={flow ? "row" : undefined} data-row={r} data-header={r < headerCount ? "1" : undefined} className="group/row">
								{spec.row.cells.map((cell, c) => (
									<td
										key={c}
										colSpan={cell.gridSpan > 1 ? cell.gridSpan : undefined}
										style={cellStyle(r, c, cell, r === rows.length - 1, c === spec.row.cells.length - 1)}
									>
										{c === 0 && spec.controls}
										{spec.cells[c]}
									</td>
								))}
							</tr>
						</Fragment>
					))}
				</tbody>
			</table>
		</div>
	);
}

/** Static content of one table cell. */
function CellParagraphs({ paragraphs, locked }: { paragraphs: DocParagraph[]; locked?: string }) {
	return (
		<>
			{paragraphs.map((p, i) => (
				<ParagraphView key={i} paragraph={p} prevStyle={paragraphs[i - 1]?.style.styleId} nextStyle={paragraphs[i + 1]?.style.styleId} locked={locked} />
			))}
		</>
	);
}

// ---------------------------------------------------------------------------
// Pagination
//
// Content flows in one column over the page sheets. After every render the
// flow is measured, and items that would cross a page's bottom margin get a
// spacer that moves them to the top of the next page (rows of a table move
// individually, like Word, and the row before the break gets its bottom
// border). Elements are never re-mounted, so the caret stays where it is.
// ---------------------------------------------------------------------------

type PageMetrics = { pageH: number; top: number; bottom: number };

/** Rows directly before a table row: [spacer row, repeated header rows...]. */
function rowExtras(row: HTMLElement) {
	const repeats: HTMLElement[] = [];
	let el = row.previousElementSibling as HTMLElement | null;
	while (el?.hasAttribute("data-repeat")) {
		repeats.unshift(el);
		el = el.previousElementSibling as HTMLElement | null;
	}
	const spacer = el?.hasAttribute("data-spacer") ? el : null;
	return { spacer, repeats, prevRow: (spacer?.previousElementSibling as HTMLElement | null) ?? null };
}

function resetSpacer(el: HTMLElement) {
	if (el.dataset.flow === "row") {
		if (el.dataset.row === "0") {
			const wrapper = el.closest<HTMLElement>("[data-table]");
			if (wrapper) wrapper.style.marginTop = "";
			return;
		}
		const { spacer, repeats, prevRow } = rowExtras(el);
		const td = spacer?.firstElementChild as HTMLElement | null;
		if (td) td.style.height = "0px";
		for (const r of repeats) r.style.display = "none";
		prevRow?.removeAttribute("data-page-end");
		return;
	}
	el.style.marginTop = el.dataset.mt ?? "";
}

/**
 * Moves `el` down so that its top is at `gapAbove` below the previous item's
 * bottom. Returns the extra height added above the item itself (repeated
 * header rows), which also moves everything after it.
 */
function pushTo(el: HTMLElement, gapAbove: number, add: number): number {
	if (el.dataset.flow === "row") {
		if (el.dataset.row === "0") {
			const wrapper = el.closest<HTMLElement>("[data-table]");
			if (wrapper) wrapper.style.marginTop = `${gapAbove}px`;
			return 0;
		}
		const { spacer, repeats, prevRow } = rowExtras(el);
		const td = spacer?.firstElementChild as HTMLElement | null;
		if (td) td.style.height = `${add}px`;
		prevRow?.setAttribute("data-page-end", "");
		let extra = 0;
		for (const r of repeats) {
			r.style.display = "table-row";
			extra += r.getBoundingClientRect().height;
		}
		return extra;
	}
	// Margins collapse: a margin of exactly the gap puts the paragraph at the page top.
	el.style.marginTop = `${gapAbove}px`;
	return 0;
}

function paginate(flow: HTMLElement, m: PageMetrics): number {
	const items = Array.from(flow.querySelectorAll<HTMLElement>("[data-flow]"));
	for (const el of items) resetSpacer(el);
	const base = flow.getBoundingClientRect().top;
	const rects = items.map((el) => {
		const r = el.getBoundingClientRect();
		return { top: r.top - base, h: r.height };
	});

	const stride = m.pageH + PAGE_GAP_PX;
	const contentH = m.pageH - m.top - m.bottom;
	let shift = 0;
	let prevBottom = m.top;
	let breakPending = false;
	let lastPage = 0;

	items.forEach((el, i) => {
		const h = rects[i].h;
		const y = rects[i].top + shift;
		const page = Math.floor(y / stride);
		const pageTop = page * stride + m.top;
		const pageBottom = page * stride + m.pageH - m.bottom;
		const prevPage = Math.floor((prevBottom - 0.01) / stride);
		let target = y;

		if (i > 0 && (breakPending || el.dataset.breakBefore)) {
			target = (prevPage + 1) * stride + m.top;
		} else if (y < pageTop - 0.5) {
			target = pageTop;
		} else {
			let need = h;
			if (el.dataset.keepNext && i + 1 < items.length) need += rects[i + 1].h;
			if (y + need > pageBottom + 0.5 && y > pageTop + 0.5 && h <= contentH) target = (page + 1) * stride + m.top;
		}

		let extra = 0;
		const add = target - y;
		if (add > 0.5) {
			// Like Word, an item that starts a page loses its space before.
			extra = pushTo(el, target - prevBottom, add);
			target += extra;
			shift += target - y;
		}
		breakPending = !!el.dataset.breakAfter;
		prevBottom = target + h;
		lastPage = Math.max(lastPage, Math.floor((target + Math.max(h, 1) - 0.01) / stride));
	});
	return lastPage + 1;
}

// ---------------------------------------------------------------------------
// Editing helpers
// ---------------------------------------------------------------------------

const sameKey = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Base text formatting for a value (bold comes from **markup**, not from the template). */
function valueStyle(paragraph: DocParagraph, value?: string): RunStyle {
	if (value === undefined || value.includes("**")) return { ...paragraph.textStyle, bold: paragraph.style.markRun.bold ?? false };
	return paragraph.textStyle;
}

const textOf = (value: JsonValue | undefined) =>
	value === undefined ? "" : isPrimitive(value) ? primitiveText(value) : Array.isArray(value) && value.every(isPrimitive) ? value.map(primitiveText).join(", ") : "";

function fallbackParagraph(kind: "heading" | "paragraph" | "bullet"): DocParagraph {
	const markRun: RunStyle = kind === "heading" ? { font: "Calibri", sizePt: 18, bold: true, color: "#005051" } : { font: "Calibri", sizePt: 11 };
	return {
		kind: "paragraph",
		runs: [],
		pageBreak: false,
		text: "",
		textStyle: markRun,
		style: {
			styleId: kind === "heading" ? "Heading1" : kind === "bullet" ? "ListBullet" : "Normal",
			align: "left",
			beforePt: kind === "heading" ? 14 : 0,
			afterPt: kind === "bullet" ? 2 : 6,
			line: { kind: "multiple", value: 1.15 },
			leftPt: kind === "bullet" ? 18 : 0,
			rightPt: 0,
			firstLinePt: kind === "bullet" ? -18 : 0,
			keepNext: kind === "heading",
			contextualSpacing: kind === "bullet",
			pageBreakBefore: false,
			marker: kind === "bullet" ? { text: "•" } : undefined,
			markRun,
		},
	};
}

function MarginControls({ children, label }: { children: ReactNode; label: string }) {
	return (
		<div
			role="toolbar"
			aria-label={label}
			contentEditable={false}
			className="wd-controls pointer-events-none absolute right-full top-0 mr-2 flex gap-0.5 opacity-0 transition-opacity group-hover/para:pointer-events-auto group-hover/para:opacity-100 group-focus-within/para:pointer-events-auto group-focus-within/para:opacity-100 group-hover/row:pointer-events-auto group-hover/row:opacity-100 group-focus-within/row:pointer-events-auto group-focus-within/row:opacity-100"
			style={{ textIndent: 0, lineHeight: 1 }}
		>
			{children}
		</div>
	);
}

function ControlButton({ label, onClick, children, disabled }: { label: string; onClick: () => void; children: ReactNode; disabled?: boolean }) {
	return (
		<button
			type="button"
			aria-label={label}
			title={label}
			disabled={disabled}
			onMouseDown={(e) => e.preventDefault()}
			onClick={onClick}
			className="flex size-6 items-center justify-center rounded border border-raise-border bg-card text-muted-foreground shadow-sm hover:bg-raise-surface hover:text-primary disabled:opacity-30 [&_svg]:size-3.5"
		>
			{children}
		</button>
	);
}

// ---------------------------------------------------------------------------
// The document
// ---------------------------------------------------------------------------

export function WordDocument({ bound, state, printedProject, editable, onChange }: WordDocumentProps) {
	const { docx } = bound;
	const { page } = docx;
	const metrics: PageMetrics = {
		pageH: page.heightPt * PX_PER_PT,
		top: page.marginTopPt * PX_PER_PT,
		bottom: page.marginBottomPt * PX_PER_PT,
	};
	const pageW = page.widthPt * PX_PER_PT;
	const flowRef = useRef<HTMLDivElement>(null);
	const [pageCount, setPageCount] = useState(1);
	const stateRef = useRef(state);
	stateRef.current = state;
	const pendingFocus = useRef<string | null>(null);

	const { content, renames } = state;
	const resolve = (path: Path) => resolvePath(path, renames);

	// Pagination after every render, and whenever the flow changes size (fonts, images).
	// No dependency list on purpose: any render can move content between pages.
	// It settles: the page count only changes when the measured layout does.
	// eslint-disable-next-line react-hooks/exhaustive-deps
	useLayoutEffect(() => {
		const flow = flowRef.current;
		if (!flow) return;
		const pages = paginate(flow, metrics);
		if (pages !== pageCount) setPageCount(pages);
		if (pendingFocus.current) {
			const el = flow.querySelector<HTMLElement>(`[data-edit-id="${CSS.escape(pendingFocus.current)}"]`);
			pendingFocus.current = null;
			if (el) {
				el.focus();
				const range = document.createRange();
				range.selectNodeContents(el);
				range.collapse(false);
				const selection = window.getSelection();
				selection?.removeAllRanges();
				selection?.addRange(range);
			}
		}
	});
	useEffect(() => {
		const flow = flowRef.current;
		if (!flow) return;
		let frame = 0;
		const observer = new ResizeObserver(() => {
			cancelAnimationFrame(frame);
			frame = requestAnimationFrame(() => setPageCount(paginate(flow, metrics)));
		});
		observer.observe(flow);
		void document.fonts?.ready.then(() => setPageCount(paginate(flow, metrics)));
		return () => {
			cancelAnimationFrame(frame);
			observer.disconnect();
		};
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [bound]);

	// -- operations ---------------------------------------------------------

	const setValue = (path: Path, text: string, joined: boolean) =>
		onChange((s) => {
			const original = getIn(s.content, path);
			let next: JsonValue;
			if (joined) next = text.trim() ? text.split(/\s*,\s+|\s*,$/).map((t) => t.trim()) : [];
			else next = isPrimitive(original) ? fromText(text, original as JsonPrimitive) : text;
			return { ...s, content: setIn(s.content, path, next) as DocContent };
		}, `value:${pathKey(path)}`);

	/** Renames the key at `path` (current path). False when the name is empty or taken. */
	const renameAt = (path: Path, name: string, renameId: string | null): boolean => {
		const s = stateRef.current;
		const parentPath = path.slice(0, -1);
		const oldName = path[path.length - 1] as string;
		const parent = getIn(s.content, parentPath);
		if (!isPlainObject(parent) || !(oldName in parent)) return false;
		if (!name.trim()) return false;
		if (Object.keys(parent).some((k) => k !== oldName && sameKey(k, name))) return false;
		onChange(
			(st) => ({
				...st,
				content: setIn(st.content, parentPath, renameKey(getIn(st.content, parentPath) as Record<string, JsonValue>, oldName, name)) as DocContent,
				renames: renameId ? { ...st.renames, [renameId]: name } : st.renames,
			}),
			`rename:${renameId ?? pathKey(path)}`,
		);
		return true;
	};

	/** Renames a record field (a column) in every record of the array. */
	const renameField = (arrayPath: Path, oldName: string, name: string, renameId: string): boolean => {
		const records = getIn(stateRef.current.content, arrayPath);
		if (!Array.isArray(records) || !name.trim()) return false;
		if (records.some((r) => isPlainObject(r) && Object.keys(r).some((k) => k !== oldName && sameKey(k, name)))) return false;
		onChange(
			(st) => {
				const list = getIn(st.content, arrayPath) as JsonValue[];
				const next = list.map((r) => (isPlainObject(r) && oldName in r ? renameKey(r, oldName, name) : r));
				return { ...st, content: setIn(st.content, arrayPath, next) as DocContent, renames: { ...st.renames, [renameId]: name } };
			},
			`rename:${renameId}`,
		);
		return true;
	};

	const setProject = (field: ProjectField, text: string) =>
		onChange((s) => ({ ...s, project: { ...s.project, [field]: text } }), `project:${field}`);

	const updateArray = (path: Path, update: (items: JsonValue[]) => JsonValue[]) =>
		onChange((s) => {
			const current = getIn(s.content, path);
			return { ...s, content: setIn(s.content, path, update(Array.isArray(current) ? current : [])) as DocContent };
		});

	const moveSection = (key: string, delta: number) =>
		onChange((s) => {
			const entries = Object.entries(s.content);
			const from = entries.findIndex(([k]) => k === key);
			const to = from + delta;
			if (from < 0 || to < 0 || to >= entries.length) return s;
			const [entry] = entries.splice(from, 1);
			entries.splice(to, 0, entry);
			return { ...s, content: Object.fromEntries(entries) };
		});

	const removeSection = (key: string) =>
		onChange((s) => ({ ...s, content: Object.fromEntries(Object.entries(s.content).filter(([k]) => k !== key)) }));

	// -- what is shown --------------------------------------------------------

	const numbers = numberHeadings(bound, content, renames);
	const sectionIdByKey = useMemo(() => sectionIdMap(bound, renames, state.added), [bound, renames, state.added]);

	const templates = {
		heading1: bound.templates.heading1 ?? fallbackParagraph("heading"),
		paragraph: bound.templates.paragraph ?? fallbackParagraph("paragraph"),
		bullet: bound.templates.bullet ?? fallbackParagraph("bullet"),
	};

	type FlowItem = { key: string; styleId?: string; render: (prev?: string, next?: string) => ReactNode };
	const items: FlowItem[] = [];
	const pushParagraph = (key: string, paragraph: DocParagraph, options: Omit<ParagraphProps, "paragraph" | "prevStyle" | "nextStyle" | "flow"> = {}) =>
		items.push({
			key,
			styleId: (options.style ?? paragraph.style).styleId,
			render: (prev, next) => <ParagraphView key={key} paragraph={paragraph} prevStyle={prev} nextStyle={next} flow {...options} />,
		});
	const pushNode = (key: string, node: ReactNode) => items.push({ key, render: () => node });

	const editableValue = (path: Path, paragraph: DocParagraph, opts: { enter?: EnterMode; joined?: boolean; label?: string } = {}) => {
		const value = getIn(content, path);
		const text = textOf(value);
		const joinedUnsafe = opts.joined && Array.isArray(value) && value.some((v) => typeof v === "string" && v.includes(","));
		if (value === undefined || (!isPrimitive(value) && !opts.joined) || joinedUnsafe) {
			return <RunsView runs={paragraph.runs} />;
		}
		return (
			<EditableText
				editId={`value:${pathKey(path)}`}
				value={text}
				allowBold={typeof value === "string"}
				enter={opts.enter ?? "newline"}
				disabled={!editable}
				label={opts.label}
				placeholder="Type here"
				style={runCss(valueStyle(paragraph, typeof value === "string" ? value : undefined))}
				onChange={(t) => setValue(path, t, !!opts.joined)}
			/>
		);
	};

	const editableKey = (path: Path, renameId: string | null, paragraph: DocParagraph, label: string) => (
		<EditableText
			editId={`key:${renameId ?? pathKey(path)}`}
			value={String(path[path.length - 1])}
			enter="finish"
			disabled={!editable}
			label={label}
			invalidMessage="A heading can't be empty or the same as another heading here."
			placeholder="Heading"
			style={runCss(paragraph.textStyle)}
			onChange={(t) => renameAt(path, t, renameId)}
		/>
	);

	// Cells --------------------------------------------------------------------

	const renderBoundCell = (binding: CellBinding | null, cellParagraphs: DocParagraph[], rowLabel?: string): ReactNode => {
		const first = cellParagraphs[0] ?? fallbackParagraph("paragraph");
		const wrap = (child: ReactNode) => <ParagraphView paragraph={first}>{child}</ParagraphView>;
		if (!binding) return <CellParagraphs paragraphs={cellParagraphs} locked={LOCKED_HINT} />;
		switch (binding.kind) {
			case "leaf":
			case "joined": {
				const path = resolve(binding.path);
				return wrap(editableValue(path, first, { joined: binding.kind === "joined", label: rowLabel }));
			}
			case "key": {
				const path = resolve(binding.path);
				return wrap(editableKey(path, pathKey(binding.path), first, "Label"));
			}
			case "field": {
				const arrayPath = resolve(binding.arrayPath);
				const renameId = wildcardKey([...binding.arrayPath, 0, binding.field]);
				const current = (resolvePath([...binding.arrayPath, 0, binding.field], renames).at(-1) as string) ?? binding.field;
				return wrap(
					<EditableText
						editId={`field:${renameId}`}
						value={current}
						enter="finish"
						disabled={!editable}
						label="Column heading"
						invalidMessage="A column heading can't be empty or the same as another column."
						style={runCss(first.textStyle)}
						onChange={(t) => renameField(arrayPath, current, t, renameId)}
					/>,
				);
			}
			case "project":
				return wrap(
					<EditableText
						editId={`project:${binding.field}:${rowLabel ?? ""}`}
						value={state.project[binding.field] ?? ""}
						enter="finish"
						disabled={!editable}
						label={`${rowLabel ?? "Project detail"} (project details)`}
						style={runCss(first.textStyle)}
						onChange={(t) => setProject(binding.field, t)}
					/>,
				);
		}
	};

	const renderTable = (key: string, segment: Extract<Segment, { kind: "table" }>) => {
		const rows: RowSpec[] = segment.block.rows.map((row, r) => ({
			key: `${key}-r${r}`,
			row,
			cells: row.cells.map((cell, c) => renderBoundCell(segment.cells[r]?.[c] ?? null, cell.paragraphs, row.cells[0]?.text)),
		}));
		pushNode(key, <TableView key={key} table={segment.block} rows={rows} />);
	};

	const renderRecords = (key: string, segment: Extract<Segment, { kind: "records" }>) => {
		const arrayPath = resolve(segment.path);
		const records = getIn(content, arrayPath);
		const list = Array.isArray(records) ? records : [];
		const { block, headerRows } = segment;
		const header = block.rows.slice(0, headerRows);
		const body = block.rows.slice(headerRows);
		const template = body[0] ?? header[header.length - 1];
		const rows: RowSpec[] = header.map((row, r) => ({
			key: `${key}-h${r}`,
			row,
			repeatCells: row.cells.map((cell, c) => {
				const first = cell.paragraphs[0] ?? fallbackParagraph("paragraph");
				const name = r === headerRows - 1 ? (resolvePath([...segment.path, 0, segment.columns[c]], renames).at(-1) as string) : cell.text;
				return (
					<ParagraphView paragraph={first}>
						<span style={runCss(first.textStyle)}>{name}</span>
					</ParagraphView>
				);
			}),
			cells: row.cells.map((cell, c) =>
				r === headerRows - 1
					? renderBoundCell({ kind: "field", arrayPath: segment.path, field: segment.columns[c] }, cell.paragraphs)
					: <CellParagraphs paragraphs={cell.paragraphs} locked={LOCKED_HINT} />,
			),
			controls:
				editable && list.length === 0 && r === headerRows - 1 ? (
					<MarginControls label="Rows">
						<ControlButton label="Add a row" onClick={() => updateArray(arrayPath, () => [Object.fromEntries(segment.columns.map((f) => [f, ""]))])}>
							<Plus />
						</ControlButton>
					</MarginControls>
				) : undefined,
		}));
		list.forEach((record, i) => {
			const source = body[i] ?? body[body.length - 1] ?? template;
			rows.push({
				key: `${key}-b${i}`,
				row: source,
				cells: source.cells.map((cell, c) => {
					const originalField = segment.columns[c];
					const field = resolvePath([...segment.path, i, originalField], renames).at(-1) as string;
					const first = cell.paragraphs[0] ?? fallbackParagraph("paragraph");
					const value = isPlainObject(record) ? record[field] : undefined;
					if (value !== undefined && !isPrimitive(value) && !(Array.isArray(value) && value.every(isPrimitive))) {
						return <CellParagraphs paragraphs={cell.paragraphs} locked={LOCKED_HINT} />;
					}
					return (
						<ParagraphView paragraph={first}>
							<EditableText
								editId={`value:${pathKey([...arrayPath, i, field])}`}
								value={textOf(value)}
								allowBold={typeof value === "string" || value === undefined}
								enter="newline"
								disabled={!editable}
								label={field}
								placeholder="—"
								style={runCss({ ...first.textStyle, bold: first.style.markRun.bold ?? false })}
								onChange={(t) => setValue([...arrayPath, i, field], t, Array.isArray(value))}
							/>
						</ParagraphView>
					);
				}),
				controls: editable ? (
					<MarginControls label={`Row ${i + 1}`}>
						<ControlButton
							label="Insert a row below"
							onClick={() => {
								updateArray(arrayPath, (items) => insertAt(items, i + 1, emptyLike(items[i] ?? {})));
								pendingFocus.current = `value:${pathKey([...arrayPath, i + 1, resolvePath([...segment.path, 0, segment.columns[0]], renames).at(-1) as string])}`;
							}}
						>
							<Plus />
						</ControlButton>
						<ControlButton label="Delete this row" onClick={() => updateArray(arrayPath, (items) => removeAt(items, i))}>
							<Trash2 />
						</ControlButton>
					</MarginControls>
				) : undefined,
			});
		});
		pushNode(key, <TableView key={key} table={block} rows={rows} />);
	};

	// Lists ----------------------------------------------------------------------

	const renderList = (key: string, arrayPath: Path, template: DocParagraph) => {
		const value = getIn(content, arrayPath);
		const list = Array.isArray(value) ? value : [];
		const base = { ...template.textStyle, bold: template.style.markRun.bold ?? false };
		list.forEach((item, i) => {
			const itemPath = [...arrayPath, i];
			const isText = isPrimitive(item);
			pushParagraph(`${key}-${i}`, template, {
				children: isText ? (
					<EditableText
						editId={`value:${pathKey(itemPath)}`}
						value={primitiveText(item as JsonPrimitive)}
						allowBold={typeof item === "string"}
						enter="list"
						disabled={!editable}
						label="List item"
						placeholder="List item"
						style={runCss(base)}
						onChange={(t) => setValue(itemPath, t, false)}
						onEnter={() => {
							updateArray(arrayPath, (items) => insertAt(items, i + 1, ""));
							pendingFocus.current = `value:${pathKey([...arrayPath, i + 1])}`;
						}}
						onBackspaceEmpty={() => {
							if (list.length <= 1) return;
							updateArray(arrayPath, (items) => removeAt(items, i));
							pendingFocus.current = `value:${pathKey([...arrayPath, Math.max(0, i - 1)])}`;
						}}
					/>
				) : (
					<span title={LOCKED_HINT}>{textOf(item)}</span>
				),
				controls: editable ? (
					<MarginControls label={`Item ${i + 1}`}>
						<ControlButton
							label="Add an item below"
							onClick={() => {
								updateArray(arrayPath, (items) => insertAt(items, i + 1, ""));
								pendingFocus.current = `value:${pathKey([...arrayPath, i + 1])}`;
							}}
						>
							<Plus />
						</ControlButton>
						<ControlButton label="Delete this item" disabled={list.length <= 1} onClick={() => updateArray(arrayPath, (items) => removeAt(items, i))}>
							<Trash2 />
						</ControlButton>
					</MarginControls>
				) : undefined,
			});
		});
	};

	// Sections ------------------------------------------------------------------

	const allKeys = Object.keys(content);

	const sectionControls = (key: string) =>
		editable ? (
			<MarginControls label={`Section ${key}`}>
				<ControlButton label="Move section up" disabled={allKeys.indexOf(key) <= 0} onClick={() => moveSection(key, -1)}>
					<ArrowUp />
				</ControlButton>
				<ControlButton label="Move section down" disabled={allKeys.indexOf(key) >= allKeys.length - 1} onClick={() => moveSection(key, 1)}>
					<ArrowDown />
				</ControlButton>
				<ControlButton label="Delete section" disabled={allKeys.length <= 1} onClick={() => removeSection(key)}>
					<Trash2 />
				</ControlButton>
			</MarginControls>
		) : undefined;

	const renderHeading1 = (key: string, id: string, paragraph: DocParagraph, numbered: boolean) => {
		const number = numbered ? numbers.sections.get(key) : undefined;
		pushParagraph(`h1-${id}`, paragraph, {
			id: sectionDomId(id),
			controls: sectionControls(key),
			children: (
				<>
					{number && <span style={runCss(paragraph.textStyle)}>{`${number}. `}</span>}
					{editableKey([key], pathKey([id]), paragraph, "Section heading")}
				</>
			),
		});
	};

	const renderSegment = (key: string, segment: Segment) => {
		switch (segment.kind) {
			case "static":
				if (segment.block.kind === "table") {
					const rows: RowSpec[] = segment.block.rows.map((row, r) => ({
						key: `${key}-r${r}`,
						row,
						cells: row.cells.map((cell) => <CellParagraphs paragraphs={cell.paragraphs} locked={LOCKED_HINT} />),
					}));
					pushNode(key, <TableView key={key} table={segment.block} rows={rows} />);
				} else {
					const blank = !segment.block.text.trim() && !segment.block.runs.some((r) => r.kind === "image");
					pushParagraph(key, segment.block, { locked: blank ? undefined : LOCKED_HINT });
				}
				return;
			case "paragraph": {
				const path = resolve(segment.path);
				pushParagraph(key, segment.block, { children: editableValue(path, segment.block, { enter: "newline" }) });
				return;
			}
			case "label": {
				const path = resolve(segment.path);
				pushParagraph(key, segment.block, {
					children: (
						<>
							{editableKey(path, pathKey(segment.path), segment.block, "Label")}
							<span style={runCss(segment.block.textStyle)}>:</span>
						</>
					),
				});
				return;
			}
			case "heading": {
				const path = resolve(segment.path);
				if (getIn(content, path) === undefined) return;
				const number = segment.numbered ? numbers.subsections.get(pathKey(segment.path)) : undefined;
				pushParagraph(key, segment.block, {
					children: (
						<>
							{number && <span style={runCss(segment.block.textStyle)}>{`${number} `}</span>}
							{editableKey(path, pathKey(segment.path), segment.block, "Subsection heading")}
						</>
					),
				});
				return;
			}
			case "composite": {
				const [a, b] = segment.paths.map(resolve);
				pushParagraph(key, segment.block, {
					children: (
						<>
							{editableValue(a, segment.block, { enter: "finish", label: String(a.at(-1)) })}
							<span style={runCss(segment.block.textStyle)}>{segment.separator}</span>
							{editableValue(b, segment.block, { enter: "finish", label: String(b.at(-1)) })}
						</>
					),
				});
				return;
			}
			case "list":
				renderList(key, resolve(segment.path), segment.template);
				return;
			case "table":
				renderTable(key, segment);
				return;
			case "records":
				renderRecords(key, segment);
				return;
			case "project":
				pushParagraph(key, segment.block, {
					children: (
						<EditableText
							editId={`project:${segment.field}`}
							value={state.project[segment.field] ?? ""}
							enter="finish"
							disabled={!editable}
							label="Project name (project details)"
							style={runCss(segment.block.textStyle)}
							onChange={(t) => setProject(segment.field, t)}
						/>
					),
				});
				return;
			case "toc": {
				const entries = tableOfContents(bound, content, renames, numbers);
				entries.forEach((entry, i) => {
					const template = entry.level === 2 && segment.level2 ? segment.level2 : segment.level1;
					pushParagraph(`${key}-${i}`, template, {
						locked: TOC_HINT,
						children: <span style={runCss(template.textStyle)}>{entry.text}</span>,
					});
				});
				return;
			}
		}
	};

	bound.preamble.forEach((segment, i) => renderSegment(`pre-${i}`, segment));

	for (const key of allKeys) {
		const id = sectionIdByKey.get(key) ?? key;
		const section = bound.sections.get(id);
		if (section) {
			section.segments.forEach((segment, i) => {
				if (i === 0 && segment.kind === "heading" && segment.level === 1) {
					renderHeading1(key, id, segment.block, section.numbered);
				} else {
					renderSegment(`s-${id}-${i}`, segment);
				}
			});
			continue;
		}
		// A section added in the editor (or not yet in the Word file).
		renderHeading1(key, id, templates.heading1, true);
		const value = content[key];
		if (Array.isArray(value) && value.every(isPrimitive)) {
			renderList(`s-${id}-list`, [key], templates.bullet);
			if (value.length === 0) {
				pushParagraph(`s-${id}-empty`, templates.paragraph, {
					style: { ...templates.paragraph.style, marker: undefined },
					controls: editable ? (
						<MarginControls label="List">
							<ControlButton label="Add an item" onClick={() => updateArray([key], () => [""])}>
								<Plus />
							</ControlButton>
						</MarginControls>
					) : undefined,
					children: <span className="text-muted-foreground">(empty list)</span>,
				});
			}
		} else if (isPrimitive(value)) {
			pushParagraph(`s-${id}-p`, templates.paragraph, { style: { ...templates.paragraph.style, marker: undefined }, children: editableValue([key], templates.paragraph) });
		} else {
			pushParagraph(`s-${id}-x`, templates.paragraph, {
				locked: "This section isn't in the Word file yet. It is kept unchanged when you save.",
				children: <span style={runCss(templates.paragraph.textStyle)}>{JSON.stringify(value)}</span>,
			});
		}
	}

	bound.trailer.forEach((segment, i) => renderSegment(`post-${i}`, segment));

	// Header and footer, with the current project name.
	const headerFooter = (paragraphs: DocParagraph[], pageNumber: number) =>
		paragraphs.map((p, i) => {
			const runs = p.runs.map((run) =>
				run.kind === "text" && printedProject.projectName && state.project.projectName && printedProject.projectName !== state.project.projectName
					? { ...run, text: run.text.split(printedProject.projectName).join(state.project.projectName) }
					: run,
			);
			return (
				<ParagraphView key={i} paragraph={p} locked={LOCKED_HINT}>
					<RunsView runs={runs} page={{ number: pageNumber, count: pageCount }} />
				</ParagraphView>
			);
		});

	const stride = metrics.pageH + PAGE_GAP_PX;

	const addSection = (kind: "paragraph" | "list") => {
		const id = `${NEW_SECTION_PREFIX}${Date.now()}`;
		onChange((s) => {
			const taken = Object.keys(s.content);
			let name = "New Section";
			for (let n = 2; taken.some((k) => sameKey(k, name)); n++) name = `New Section ${n}`;
			return {
				...s,
				content: { ...s.content, [name]: kind === "list" ? [""] : "" },
				renames: { ...s.renames, [pathKey([id])]: name },
				added: [...s.added, id],
			};
		});
		pendingFocus.current = `key:${pathKey([id])}`;
	};

	return (
		<div className="mx-auto flex w-fit min-w-full flex-col items-center gap-4">
		<style>{WORD_CSS}</style>
		<div
			className="wd-canvas relative mx-auto"
			style={{ width: pageW, height: pageCount * stride - PAGE_GAP_PX }}
			aria-label="Document pages"
		>
			{Array.from({ length: pageCount }, (_, k) => (
				<div
					key={k}
					aria-hidden
					className="absolute left-0 bg-white shadow-[0_1px_3px_rgba(0,0,0,0.18),0_4px_16px_rgba(0,0,0,0.08)]"
					style={{ top: k * stride, width: pageW, height: metrics.pageH }}
				>
					<div className="absolute" style={{ top: `${page.headerPt}pt`, left: `${page.marginLeftPt}pt`, right: `${page.marginRightPt}pt` }}>
						{headerFooter(docx.header, k + 1)}
					</div>
					<div className="absolute" style={{ bottom: `${page.footerPt}pt`, left: `${page.marginLeftPt}pt`, right: `${page.marginRightPt}pt` }}>
						{headerFooter(docx.footer, k + 1)}
					</div>
				</div>
			))}
			<div
				ref={flowRef}
				className="absolute top-0"
				style={{ left: `${page.marginLeftPt}pt`, width: `${page.widthPt - page.marginLeftPt - page.marginRightPt}pt`, paddingTop: metrics.top }}
			>
				{items.map((item, i) => (
					<Fragment key={item.key}>{item.render(items[i - 1]?.styleId, items[i + 1]?.styleId)}</Fragment>
				))}
			</div>
		</div>
		{editable && (
			<div className="flex flex-wrap items-center justify-center gap-2" style={{ width: pageW }}>
				<button type="button" onClick={() => addSection("paragraph")} className={ADD_BUTTON}>
					<Plus className="size-4" />
					Add section with a paragraph
				</button>
				<button type="button" onClick={() => addSection("list")} className={ADD_BUTTON}>
					<Plus className="size-4" />
					Add section with a bullet list
				</button>
			</div>
		)}
		</div>
	);
}

const ADD_BUTTON =
	"inline-flex items-center gap-2 rounded-lg border border-dashed border-raise-border bg-card px-4 py-2.5 text-sm font-medium text-muted-foreground transition-colors hover:border-raise-champagne hover:bg-raise-ivory hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40";

/** Editing affordances. They never change the size of the text, so pagination is unaffected. */
const WORD_CSS = `
.wd-canvas .wd-edit { outline: none; border-radius: 2px; cursor: text; transition: box-shadow 120ms, background-color 120ms; }
.wd-canvas .wd-edit[contenteditable="true"]:hover { box-shadow: 0 0 0 1px rgba(200,150,46,.55); background-color: rgba(200,150,46,.06); }
.wd-canvas .wd-edit[contenteditable="true"]:focus { box-shadow: 0 0 0 2px rgba(0,80,81,.55); background-color: rgba(0,80,81,.05); }
.wd-canvas .wd-edit[aria-invalid="true"] { box-shadow: 0 0 0 2px rgba(220,38,38,.75) !important; background-color: rgba(220,38,38,.06); }
.wd-canvas .wd-edit:empty::before { content: attr(data-placeholder); color: #9ca3af; font-style: italic; }
.wd-canvas .wd-locked { cursor: default; }
.wd-canvas tr[data-page-end] > td { border-bottom: var(--wd-page-end) !important; }
.wd-canvas td .wd-edit { display: inline-block; min-width: 100%; overflow-wrap: anywhere; }
`;

