import {
	createContext,
	Fragment,
	useContext,
	useLayoutEffect,
	useRef,
	useState,
	type KeyboardEvent,
} from "react";
import { ArrowDown, ArrowUp, Check, Pencil, Plus, Trash2, X } from "lucide-react";

import { Button } from "~/components/ui/button";
import { Input } from "~/components/ui/input";
import { cn } from "~/lib/utils";
import {
	DOCUMENT_CONTROL_KEY,
	classifyArray,
	emptyLike,
	fromText,
	insertAt,
	isKeyValueObject,
	isPrimitive,
	move,
	numberSections,
	removeAt,
	renameKey,
	sectionId,
	setIn,
	toText,
	updateArray,
	type DocContent,
	type JsonObject,
	type JsonPrimitive,
	type JsonValue,
	type Path,
} from "~/lib/document-content";

// ---------------------------------------------------------------------------
// Editor context
// ---------------------------------------------------------------------------

export type ActiveField = {
	element: HTMLTextAreaElement;
	/** Replaces the field's text (one undo step). */
	replace: (text: string) => void;
};

type EditorContextValue = {
	change: (updater: (content: DocContent) => DocContent, group?: string) => void;
	idPrefix: string;
	/** The text field that has (or last had) focus; used by the Bold button. */
	activeFieldRef: React.MutableRefObject<ActiveField | null>;
	disabled?: boolean;
};

const EditorContext = createContext<EditorContextValue | null>(null);

const useEditor = () => {
	const ctx = useContext(EditorContext);
	if (!ctx) throw new Error("Editor components must be used inside <StructuredEditor>");
	return ctx;
};

const pathKey = (path: Path) => JSON.stringify(path);

/** Focuses a text field after React has rendered it. */
const focusField = (path: Path, caret: "start" | "end" = "end") => {
	requestAnimationFrame(() => {
		const el = document.querySelector<HTMLTextAreaElement>(
			`[data-field="${CSS.escape(pathKey(path))}"]`,
		);
		if (!el) return;
		el.focus();
		const pos = caret === "end" ? el.value.length : 0;
		el.setSelectionRange(pos, pos);
	});
};

/**
 * Wraps the selection of a text field in **bold** markup (the only text
 * formatting the backend's Word export supports). With no selection, inserts
 * an empty bold marker and places the caret inside it.
 */
export function toggleBold(field: ActiveField | null) {
	if (!field || !field.element.isConnected) return false;
	const el = field.element;
	const { selectionStart: start, selectionEnd: end, value } = el;
	const selected = value.slice(start, end);

	let next: string;
	let caretStart: number;
	let caretEnd: number;
	const wrapped = value.slice(start - 2, start) === "**" && value.slice(end, end + 2) === "**";
	if (wrapped) {
		// Already bold: remove the markers around the selection.
		next = value.slice(0, start - 2) + selected + value.slice(end + 2);
		caretStart = start - 2;
		caretEnd = end - 2;
	} else if (/^\*\*[\s\S]*\*\*$/.test(selected) && selected.length >= 4) {
		next = value.slice(0, start) + selected.slice(2, -2) + value.slice(end);
		caretStart = start;
		caretEnd = end - 4;
	} else {
		next = `${value.slice(0, start)}**${selected}**${value.slice(end)}`;
		caretStart = start + 2;
		caretEnd = end + 2;
	}
	field.replace(next);
	requestAnimationFrame(() => {
		el.focus();
		el.setSelectionRange(caretStart, caretEnd);
	});
	return true;
}

// ---------------------------------------------------------------------------
// Text field
// ---------------------------------------------------------------------------

type TextFieldProps = {
	path: Path;
	value: JsonPrimitive;
	placeholder?: string;
	variant?: "paragraph" | "item" | "cell" | "value";
	label?: string;
	onEnter?: () => void;
	onBackspaceEmpty?: () => void;
};

function TextField({ path, value, placeholder, variant = "paragraph", label, onEnter, onBackspaceEmpty }: TextFieldProps) {
	const { change, activeFieldRef, disabled } = useEditor();
	const ref = useRef<HTMLTextAreaElement>(null);
	const text = toText(value);

	// Grow with the content: no inner scrollbars.
	useLayoutEffect(() => {
		const el = ref.current;
		if (!el) return;
		el.style.height = "0px";
		el.style.height = `${el.scrollHeight}px`;
	}, [text]);

	const update = (next: string, group = `type:${pathKey(path)}`) =>
		change((content) => setIn(content, path, fromText(next, value)) as DocContent, group);

	const register = () => {
		if (ref.current) {
			activeFieldRef.current = {
				element: ref.current,
				replace: (next) => update(next, undefined),
			};
		}
	};

	const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
		if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b") {
			e.preventDefault();
			register();
			toggleBold(activeFieldRef.current);
			return;
		}
		if (e.key === "Enter" && !e.shiftKey && onEnter) {
			e.preventDefault();
			onEnter();
			return;
		}
		if (e.key === "Backspace" && onBackspaceEmpty && text === "") {
			e.preventDefault();
			onBackspaceEmpty();
		}
	};

	return (
		<textarea
			ref={ref}
			data-field={pathKey(path)}
			aria-label={label ?? placeholder}
			value={text}
			rows={1}
			disabled={disabled}
			placeholder={placeholder}
			onFocus={register}
			onChange={(e) => update(e.target.value)}
			onKeyDown={handleKeyDown}
			spellCheck
			className={cn(
				"block w-full resize-none overflow-hidden bg-transparent text-foreground outline-none transition-[background-color,box-shadow] duration-150 placeholder:text-muted-foreground/60 disabled:opacity-60",
				"rounded-md hover:bg-raise-ivory focus:bg-raise-ivory focus:shadow-[0_0_0_2px_hsl(var(--ring)/0.35)]",
				variant === "paragraph" && "-mx-2 px-2 py-1 text-[15px] leading-7",
				variant === "item" && "-mx-1 px-1 py-0.5 text-[15px] leading-7",
				variant === "cell" && "px-2 py-1.5 text-sm leading-6",
				variant === "value" && "-mx-1 px-1 py-0.5 text-[15px] leading-7",
			)}
		/>
	);
}

// ---------------------------------------------------------------------------
// Small controls
// ---------------------------------------------------------------------------

function IconAction({
	label,
	onClick,
	disabled,
	danger,
	children,
}: {
	label: string;
	onClick: () => void;
	disabled?: boolean;
	danger?: boolean;
	children: React.ReactNode;
}) {
	return (
		<button
			type="button"
			aria-label={label}
			title={label}
			onClick={onClick}
			disabled={disabled}
			className={cn(
				"flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 disabled:pointer-events-none disabled:opacity-30",
				danger ? "hover:bg-destructive/10 hover:text-destructive" : "hover:bg-raise-surface hover:text-primary",
			)}
		>
			{children}
		</button>
	);
}

function AddButton({ label, onClick }: { label: string; onClick: () => void }) {
	const { disabled } = useEditor();
	return (
		<button
			type="button"
			onClick={onClick}
			disabled={disabled}
			className="inline-flex items-center gap-1.5 self-start rounded-md px-2 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-raise-surface hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 disabled:opacity-50"
		>
			<Plus className="size-3.5" />
			{label}
		</button>
	);
}

/** Row actions that appear on hover / focus. */
const rowActions =
	"flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover/row:opacity-100 group-focus-within/row:opacity-100";

// ---------------------------------------------------------------------------
// Lists, tables, records
// ---------------------------------------------------------------------------

function ListEditor({ path, items }: { path: Path; items: JsonValue[] }) {
	const { change } = useEditor();
	const setItems = (update: (items: JsonValue[]) => JsonValue[]) =>
		change((content) => updateArray(content, path, update) as DocContent);

	const addAfter = (index: number) => {
		setItems((list) => insertAt(list, index + 1, ""));
		focusField([...path, index + 1], "start");
	};

	return (
		<div className="flex flex-col gap-1">
			<ul className="flex flex-col gap-0.5">
				{items.map((item, i) => (
					<li key={i} className="group/row flex items-start gap-2">
						<span aria-hidden className="mt-[0.8rem] size-1.5 shrink-0 rounded-full bg-raise-gold" />
						<div className="min-w-0 flex-1">
							<TextField
								path={[...path, i]}
								value={isPrimitive(item) ? item : JSON.stringify(item)}
								variant="item"
								label={`Item ${i + 1}`}
								placeholder="List item"
								onEnter={() => addAfter(i)}
								onBackspaceEmpty={() => {
									setItems((list) => removeAt(list, i));
									if (i > 0) focusField([...path, i - 1]);
								}}
							/>
						</div>
						<div className={cn(rowActions, "mt-0.5")}>
							<IconAction label="Move up" onClick={() => setItems((l) => move(l, i, i - 1))} disabled={i === 0}>
								<ArrowUp className="size-3.5" />
							</IconAction>
							<IconAction
								label="Move down"
								onClick={() => setItems((l) => move(l, i, i + 1))}
								disabled={i === items.length - 1}
							>
								<ArrowDown className="size-3.5" />
							</IconAction>
							<IconAction label="Remove item" danger onClick={() => setItems((l) => removeAt(l, i))}>
								<Trash2 className="size-3.5" />
							</IconAction>
						</div>
					</li>
				))}
			</ul>
			<AddButton label="Add item" onClick={() => addAfter(items.length - 1)} />
		</div>
	);
}

/** Suggests the next ID in a sequence such as FR-001, FR-002 → FR-003. */
function nextId(rows: JsonObject[], field: string): string {
	let prefix = "";
	let width = 0;
	let max = 0;
	for (const row of rows) {
		const match = /^(.*?)(\d+)$/.exec(toText(row[field] as JsonPrimitive));
		if (!match) continue;
		prefix = match[1];
		width = match[2].length;
		max = Math.max(max, Number(match[2]));
	}
	return prefix || max ? `${prefix}${String(max + 1).padStart(width, "0")}` : "";
}

function newRow(rows: JsonObject[], columns: string[]): JsonObject {
	const template = rows[0] ?? {};
	const row: JsonObject = {};
	for (const column of columns) row[column] = emptyLike(template[column] ?? "");
	const idField = columns.find((c) => /^id$/i.test(c));
	if (idField) row[idField] = nextId(rows, idField);
	return row;
}

function TableEditor({ path, rows, columns }: { path: Path; rows: JsonObject[]; columns: string[] }) {
	const { change } = useEditor();
	const setRows = (update: (items: JsonValue[]) => JsonValue[]) =>
		change((content) => updateArray(content, path, update) as DocContent);

	return (
		<div className="flex flex-col gap-1">
			<div className="overflow-x-auto rounded-lg border border-raise-border/80">
				<table className="w-full border-collapse text-left text-sm">
					<thead className="bg-raise-surface/70">
						<tr>
							{columns.map((column) => (
								<th
									key={column}
									scope="col"
									className="border-b border-raise-border/80 px-3 py-2.5 text-xs font-semibold uppercase tracking-wider text-primary"
								>
									{column}
								</th>
							))}
							<th scope="col" className="w-0 border-b border-raise-border/80">
								<span className="sr-only">Row actions</span>
							</th>
						</tr>
					</thead>
					<tbody>
						{rows.map((row, i) => (
							<tr key={i} className="group/row align-top even:bg-raise-ivory/40">
								{columns.map((column) => (
									<td key={column} className="min-w-[8rem] border-b border-raise-border/50 p-1">
										<TextField
											path={[...path, i, column]}
											value={(row[column] ?? "") as JsonPrimitive}
											variant="cell"
											label={`${column}, row ${i + 1}`}
										/>
									</td>
								))}
								<td className="border-b border-raise-border/50 px-1 py-1.5">
									<div className={rowActions}>
										<IconAction label="Move row up" onClick={() => setRows((l) => move(l, i, i - 1))} disabled={i === 0}>
											<ArrowUp className="size-3.5" />
										</IconAction>
										<IconAction
											label="Move row down"
											onClick={() => setRows((l) => move(l, i, i + 1))}
											disabled={i === rows.length - 1}
										>
											<ArrowDown className="size-3.5" />
										</IconAction>
										<IconAction label="Remove row" danger onClick={() => setRows((l) => removeAt(l, i))}>
											<Trash2 className="size-3.5" />
										</IconAction>
									</div>
								</td>
							</tr>
						))}
					</tbody>
				</table>
			</div>
			<AddButton
				label="Add row"
				onClick={() => {
					setRows((list) => [...list, newRow(list as JsonObject[], columns)]);
					focusField([...path, rows.length, columns.find((c) => !/^id$/i.test(c)) ?? columns[0]]);
				}}
			/>
		</div>
	);
}

function RecordsEditor({ path, rows, fields }: { path: Path; rows: JsonObject[]; fields: string[] }) {
	const { change } = useEditor();
	const setRows = (update: (items: JsonValue[]) => JsonValue[]) =>
		change((content) => updateArray(content, path, update) as DocContent);
	const idField = fields.find((f) => /^(id|ref|reference)$/i.test(f));

	return (
		<div className="flex flex-col gap-3">
			{rows.map((row, i) => (
				<article key={i} className="group/row rounded-lg border border-raise-border/80 bg-card p-4 transition-shadow focus-within:shadow-soft">
					<div className="mb-2 flex items-center justify-between gap-2">
						<span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
							{idField && toText(row[idField] as JsonPrimitive) ? toText(row[idField] as JsonPrimitive) : `Entry ${i + 1}`}
						</span>
						<div className={rowActions}>
							<IconAction label="Move up" onClick={() => setRows((l) => move(l, i, i - 1))} disabled={i === 0}>
								<ArrowUp className="size-3.5" />
							</IconAction>
							<IconAction
								label="Move down"
								onClick={() => setRows((l) => move(l, i, i + 1))}
								disabled={i === rows.length - 1}
							>
								<ArrowDown className="size-3.5" />
							</IconAction>
							<IconAction label="Remove entry" danger onClick={() => setRows((l) => removeAt(l, i))}>
								<Trash2 className="size-3.5" />
							</IconAction>
						</div>
					</div>
					<dl className="grid grid-cols-1 gap-x-5 gap-y-2 sm:grid-cols-[minmax(7.5rem,auto)_1fr]">
						{fields.map((field) => (
							<Fragment key={field}>
								<dt className="text-xs font-semibold uppercase tracking-wider text-muted-foreground sm:pt-2">{field}</dt>
								<dd className="min-w-0">
									<ValueEditor path={[...path, i, field]} value={row[field] ?? ""} level={5} compact />
								</dd>
							</Fragment>
						))}
					</dl>
				</article>
			))}
			<AddButton
				label="Add entry"
				onClick={() => {
					setRows((list) => [...list, newRow(list as JsonObject[], fields)]);
					const firstText = fields.find((f) => f !== idField && isPrimitive(rows[0]?.[f] ?? ""));
					if (firstText) focusField([...path, rows.length, firstText]);
				}}
			/>
		</div>
	);
}

function KeyValueEditor({ path, value }: { path: Path; value: JsonObject }) {
	return (
		<dl className="grid grid-cols-1 gap-x-6 gap-y-1.5 rounded-lg border border-raise-border/80 bg-raise-ivory/50 p-4 sm:grid-cols-[minmax(8rem,auto)_1fr]">
			{Object.entries(value).map(([key, item]) => (
				<Fragment key={key}>
					<dt className="text-xs font-semibold uppercase tracking-wider text-muted-foreground sm:pt-2">{key}</dt>
					<dd className="min-w-0">
						<TextField path={[...path, key]} value={item as JsonPrimitive} variant="value" label={key} />
					</dd>
				</Fragment>
			))}
		</dl>
	);
}

// ---------------------------------------------------------------------------
// Recursive value editor
// ---------------------------------------------------------------------------

type ValueEditorProps = {
	path: Path;
	value: JsonValue;
	level: number;
	numberPrefix?: string;
	compact?: boolean;
};

function ValueEditor({ path, value, level, numberPrefix, compact }: ValueEditorProps) {
	const { idPrefix } = useEditor();

	if (isPrimitive(value)) {
		return (
			<TextField
				path={path}
				value={value}
				variant={compact ? "value" : "paragraph"}
				placeholder={compact ? "—" : "Write this section…"}
				label={String(path[path.length - 1] ?? "Text")}
			/>
		);
	}

	if (Array.isArray(value)) {
		const shape = classifyArray(value);
		if (shape.kind === "list") return <ListEditor path={path} items={value} />;
		if (shape.kind === "table") return <TableEditor path={path} rows={value as JsonObject[]} columns={shape.columns} />;
		if (shape.kind === "records") return <RecordsEditor path={path} rows={value as JsonObject[]} fields={shape.fields} />;
		return (
			<div className="flex flex-col gap-3">
				{value.map((item, i) => (
					<ValueEditor key={i} path={[...path, i]} value={item} level={level} compact={compact} />
				))}
			</div>
		);
	}

	if (isKeyValueObject(value)) return <KeyValueEditor path={path} value={value} />;

	return (
		<div className="flex flex-col gap-5">
			{Object.entries(value).map(([key, child], i) => {
				const number = numberPrefix ? `${numberPrefix}.${i + 1}` : undefined;
				const Heading = (level <= 3 ? "h3" : "h4") as "h3" | "h4";
				return (
					<section
						key={key}
						id={compact ? undefined : sectionId(idPrefix, [...path, key])}
						className="scroll-mt-40"
					>
						<Heading className={cn("mb-1.5 font-display font-semibold text-primary", level <= 3 ? "text-base" : "text-sm")}>
							{number && <span className="mr-2 text-raise-gold">{number}</span>}
							{key}
						</Heading>
						<ValueEditor path={[...path, key]} value={child} level={level + 1} compact={compact} />
					</section>
				);
			})}
		</div>
	);
}

// ---------------------------------------------------------------------------
// Top-level sections
// ---------------------------------------------------------------------------

type SectionHeaderProps = {
	title: string;
	number?: string;
	index: number;
	count: number;
	/** Sections added in this session can be renamed. */
	renamable: boolean;
	removable: boolean;
	onRename: (title: string) => string | null;
	onMove: (to: number) => void;
	onRemove: () => void;
};

function SectionHeader({ title, number, index, count, renamable, removable, onRename, onMove, onRemove }: SectionHeaderProps) {
	const [editing, setEditing] = useState(false);
	const [draft, setDraft] = useState(title);
	const [problem, setProblem] = useState<string | null>(null);

	const commit = () => {
		const error = onRename(draft.trim());
		if (error) {
			setProblem(error);
			return;
		}
		setEditing(false);
		setProblem(null);
	};

	return (
		<div className="group/row mb-4 border-b border-raise-border/70 pb-2">
			<div className="flex items-center gap-3">
				{number && <span className="font-display text-xl font-semibold text-raise-gold">{number}.</span>}
				{editing ? (
					<form
						className="flex flex-1 items-center gap-2"
						onSubmit={(e) => {
							e.preventDefault();
							commit();
						}}
					>
						<Input
							autoFocus
							value={draft}
							onChange={(e) => setDraft(e.target.value)}
							aria-label="Section heading"
							className="h-9 font-display text-lg font-semibold"
						/>
						<IconAction label="Apply heading" onClick={commit}>
							<Check className="size-4" />
						</IconAction>
						<IconAction
							label="Cancel"
							onClick={() => {
								setEditing(false);
								setDraft(title);
								setProblem(null);
							}}
						>
							<X className="size-4" />
						</IconAction>
					</form>
				) : (
					<h2 className="min-w-0 flex-1 text-xl font-semibold text-foreground">{title}</h2>
				)}
				{!editing && (
					<div className={rowActions}>
						{renamable && (
							<IconAction
								label="Rename section"
								onClick={() => {
									setDraft(title);
									setEditing(true);
								}}
							>
								<Pencil className="size-3.5" />
							</IconAction>
						)}
						<IconAction label="Move section up" onClick={() => onMove(index - 1)} disabled={index === 0}>
							<ArrowUp className="size-3.5" />
						</IconAction>
						<IconAction label="Move section down" onClick={() => onMove(index + 1)} disabled={index === count - 1}>
							<ArrowDown className="size-3.5" />
						</IconAction>
						{removable && (
							<IconAction label="Remove section" danger onClick={onRemove}>
								<Trash2 className="size-3.5" />
							</IconAction>
						)}
					</div>
				)}
			</div>
			{problem && <p className="mt-1 text-sm text-destructive">{problem}</p>}
		</div>
	);
}

type AddSectionProps = {
	existing: string[];
	onAdd: (title: string, kind: "paragraph" | "list") => void;
};

/** Inline form for a new top-level section. */
export function AddSectionForm({ existing, onAdd }: AddSectionProps) {
	const [open, setOpen] = useState(false);
	const [title, setTitle] = useState("");
	const [kind, setKind] = useState<"paragraph" | "list">("paragraph");
	const [problem, setProblem] = useState<string | null>(null);

	const submit = () => {
		const heading = title.trim();
		if (!heading) return setProblem("Enter a heading for the new section.");
		if (existing.some((key) => key.trim().toLowerCase() === heading.toLowerCase())) {
			return setProblem("A section with this heading already exists.");
		}
		onAdd(heading, kind);
		setTitle("");
		setProblem(null);
		setOpen(false);
	};

	if (!open) {
		return (
			<button
				type="button"
				onClick={() => setOpen(true)}
				className="flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-raise-border px-4 py-4 text-sm font-medium text-muted-foreground transition-colors hover:border-raise-champagne hover:bg-raise-ivory hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
			>
				<Plus className="size-4" />
				Add section
			</button>
		);
	}

	return (
		<form
			onSubmit={(e) => {
				e.preventDefault();
				submit();
			}}
			className="flex flex-col gap-3 rounded-lg border border-raise-border bg-raise-ivory/60 p-4"
		>
			<p className="font-display text-sm font-semibold text-primary">New section</p>
			<div className="flex flex-col gap-3 sm:flex-row">
				<Input
					autoFocus
					value={title}
					onChange={(e) => setTitle(e.target.value)}
					placeholder="Section heading, e.g. Training Plan"
					aria-label="New section heading"
					className="flex-1"
				/>
				<div role="radiogroup" aria-label="Section content" className="flex rounded-md border border-input bg-card p-0.5 text-sm">
					{(
						[
							["paragraph", "Paragraph"],
							["list", "Bullet list"],
						] as const
					).map(([value, label]) => (
						<button
							key={value}
							type="button"
							role="radio"
							aria-checked={kind === value}
							onClick={() => setKind(value)}
							className={cn(
								"rounded px-3 py-1.5 transition-colors",
								kind === value ? "bg-raise-surface font-semibold text-primary" : "text-muted-foreground hover:text-foreground",
							)}
						>
							{label}
						</button>
					))}
				</div>
			</div>
			{problem && <p className="text-sm text-destructive">{problem}</p>}
			<div className="flex justify-end gap-2">
				<Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>
					Cancel
				</Button>
				<Button type="submit" size="sm">
					Add section
				</Button>
			</div>
		</form>
	);
}

// ---------------------------------------------------------------------------
// Root
// ---------------------------------------------------------------------------

type StructuredEditorProps = {
	content: DocContent;
	change: EditorContextValue["change"];
	idPrefix: string;
	activeFieldRef: EditorContextValue["activeFieldRef"];
	/** Headings of sections added in this session (they can be renamed). */
	customSections: string[];
	onCustomSectionsChange: (keys: string[]) => void;
	disabled?: boolean;
};

export function StructuredEditor({
	content,
	change,
	idPrefix,
	activeFieldRef,
	customSections,
	onCustomSectionsChange,
	disabled,
}: StructuredEditorProps) {
	const numbers = numberSections(content);
	const keys = Object.keys(content);

	const moveSection = (from: number, to: number) =>
		change((doc) => Object.fromEntries(move(Object.entries(doc), from, to)));

	const renameSection = (from: string, to: string): string | null => {
		if (!to) return "Enter a heading.";
		if (to !== from && keys.some((key) => key.trim().toLowerCase() === to.toLowerCase())) {
			return "A section with this heading already exists.";
		}
		change((doc) => renameKey(doc, from, to));
		onCustomSectionsChange(customSections.map((key) => (key === from ? to : key)));
		return null;
	};

	const removeSection = (key: string) => {
		change((doc) => Object.fromEntries(Object.entries(doc).filter(([k]) => k !== key)));
		onCustomSectionsChange(customSections.filter((k) => k !== key));
	};

	const addSection = (title: string, kind: "paragraph" | "list") => {
		change((doc) => ({ ...doc, [title]: kind === "list" ? [""] : "" }));
		onCustomSectionsChange([...customSections, title]);
		focusField(kind === "list" ? [title, 0] : [title]);
	};

	return (
		<EditorContext.Provider value={{ change, idPrefix, activeFieldRef, disabled }}>
			<div className="flex flex-col gap-10">
				{keys.map((key, index) => {
					const value = content[key];
					const isControl = key === DOCUMENT_CONTROL_KEY;
					return (
						<section key={key} id={sectionId(idPrefix, [key])} className="scroll-mt-40">
							{isControl ? (
								<h2 className="mb-3 text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">{key}</h2>
							) : (
								<SectionHeader
									title={key}
									number={numbers[key]}
									index={index}
									count={keys.length}
									renamable={customSections.includes(key)}
									removable
									onRename={(to) => renameSection(key, to)}
									onMove={(to) => moveSection(index, to)}
									onRemove={() => removeSection(key)}
								/>
							)}
							<ValueEditor path={[key]} value={value} level={3} numberPrefix={numbers[key]} />
						</section>
					);
				})}
				<AddSectionForm existing={keys} onAdd={addSection} />
			</div>
		</EditorContext.Provider>
	);
}

export default StructuredEditor;
