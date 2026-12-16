import { useLayoutEffect, useRef, type CSSProperties, type KeyboardEvent } from "react";

import { cn } from "~/lib/utils";

/*
 * Text edited in place inside the Word page.
 *
 * The element is a contentEditable span that React does not re-render while
 * the user types (that would move the caret). Its HTML is only replaced when
 * the value changes from outside, e.g. undo or redo.
 *
 * Text is stored the way the backend's Word export reads it: **double
 * asterisks** mark bold text (the only inline formatting the export applies),
 * "\n" is a line break.
 */

export type EnterMode =
	/** Enter finishes editing (headings, labels, short values). */
	| "finish"
	/** Enter inserts a line break (paragraphs, long values). */
	| "newline"
	/** Enter adds a new list item after this one. */
	| "list";

type EditableTextProps = {
	value: string;
	/** Return false to reject the text (e.g. a duplicate heading); it is then shown as invalid. */
	onChange: (text: string) => boolean | void;
	editId: string;
	enter?: EnterMode;
	/** Bold is stored as **text**; keys (headings, labels, columns) cannot be bold. */
	allowBold?: boolean;
	disabled?: boolean;
	placeholder?: string;
	label?: string;
	invalidMessage?: string;
	style?: CSSProperties;
	className?: string;
	onEnter?: () => void;
	onBackspaceEmpty?: () => void;
};

const escapeHtml = (text: string) =>
	text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function toEditableHtml(value: string, allowBold: boolean) {
	let html = escapeHtml(value);
	if (allowBold) html = html.replace(/\*\*([\s\S]+?)\*\*/g, "<strong>$1</strong>");
	html = html.replace(/\n/g, "<br>");
	// A trailing line break needs one more <br> to be visible.
	return value.endsWith("\n") ? `${html}<br>` : html;
}

const BLOCK_TAGS = new Set(["DIV", "P", "LI"]);

function isBoldElement(el: HTMLElement) {
	if (el.tagName === "B" || el.tagName === "STRONG") return true;
	const weight = el.style.fontWeight;
	return weight === "bold" || Number(weight) >= 600;
}

/** The edited element's content as stored text (**bold**, "\n"). */
function serialiseEditable(root: HTMLElement, allowBold: boolean): string {
	const walk = (node: Node, inBold: boolean): string => {
		if (node.nodeType === Node.TEXT_NODE) return (node.textContent ?? "").replace(/\u200b/g, "");
		if (!(node instanceof HTMLElement)) return "";
		if (node.tagName === "BR") return "\n";
		const bold = allowBold && !inBold && isBoldElement(node);
		let inner = "";
		node.childNodes.forEach((child) => {
			inner += walk(child, inBold || bold);
		});
		if (BLOCK_TAGS.has(node.tagName) && node !== root) inner = `\n${inner}`;
		if (bold && inner.trim()) {
			// Keep surrounding spaces outside the markers.
			const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(inner) as RegExpExecArray;
			return `${m[1]}**${m[2]}**${m[3]}`;
		}
		return inner;
	};
	let text = "";
	root.childNodes.forEach((child) => {
		text += walk(child, false);
	});
	text = text.replace(/\*\*\*\*/g, "");
	// Browsers keep a <br> at the end of an edited element; it is not content.
	if (text.endsWith("\n") && root.lastChild?.nodeName === "BR") text = text.slice(0, -1);
	if (text === "\n") text = "";
	return text;
}

export function EditableText({
	value,
	onChange,
	editId,
	enter = "newline",
	allowBold = false,
	disabled,
	placeholder,
	label,
	invalidMessage,
	style,
	className,
	onEnter,
	onBackspaceEmpty,
}: EditableTextProps) {
	const ref = useRef<HTMLSpanElement>(null);
	/** The text this element last reported (or was given). */
	const current = useRef<string | null>(null);

	useLayoutEffect(() => {
		const el = ref.current;
		if (!el || current.current === value) return;
		el.innerHTML = toEditableHtml(value, allowBold);
		current.current = value;
		el.removeAttribute("aria-invalid");
		el.removeAttribute("title");
	}, [value, allowBold]);

	const report = () => {
		const el = ref.current;
		if (!el) return;
		const text = serialiseEditable(el, allowBold);
		if (text === current.current) return;
		const accepted = onChange(text) !== false;
		if (accepted) {
			current.current = text;
			el.removeAttribute("aria-invalid");
			el.removeAttribute("title");
		} else {
			el.setAttribute("aria-invalid", "true");
			if (invalidMessage) el.setAttribute("title", invalidMessage);
		}
	};

	const onKeyDown = (e: KeyboardEvent<HTMLSpanElement>) => {
		const el = e.currentTarget;
		if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b" && !allowBold) {
			e.preventDefault();
			return;
		}
		// Formatting the backend's Word export cannot store.
		if ((e.ctrlKey || e.metaKey) && ["i", "u"].includes(e.key.toLowerCase())) {
			e.preventDefault();
			return;
		}
		if (e.key === "Escape") {
			e.preventDefault();
			el.blur();
			return;
		}
		if (e.key === "Enter") {
			if (enter === "list" && !e.shiftKey) {
				e.preventDefault();
				onEnter?.();
				return;
			}
			if (enter === "finish" && !e.shiftKey) {
				e.preventDefault();
				el.blur();
				return;
			}
			e.preventDefault();
			document.execCommand("insertLineBreak");
			return;
		}
		if (e.key === "Backspace" && onBackspaceEmpty && !el.textContent?.length) {
			e.preventDefault();
			onBackspaceEmpty();
		}
	};

	return (
		<span
			ref={ref}
			data-edit-id={editId}
			data-allow-bold={allowBold ? "true" : undefined}
			data-placeholder={placeholder}
			contentEditable={!disabled}
			suppressContentEditableWarning
			role="textbox"
			aria-label={label}
			aria-multiline={enter === "newline"}
			spellCheck
			tabIndex={disabled ? -1 : 0}
			onInput={report}
			onBlur={() => {
				const el = ref.current;
				// A rejected edit (e.g. duplicate heading) goes back to the saved text.
				if (el?.getAttribute("aria-invalid") === "true") {
					el.innerHTML = toEditableHtml(value, allowBold);
					current.current = value;
					el.removeAttribute("aria-invalid");
					el.removeAttribute("title");
				}
			}}
			onKeyDown={onKeyDown}
			onPaste={(e) => {
				e.preventDefault();
				const text = e.clipboardData.getData("text/plain");
				document.execCommand("insertText", false, enter === "newline" ? text : text.replace(/\s*\n\s*/g, " "));
			}}
			onDrop={(e) => e.preventDefault()}
			className={cn("wd-edit", className)}
			style={style}
		/>
	);
}
