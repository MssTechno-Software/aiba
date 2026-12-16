import type { CSSProperties } from "react";

import type { Border, DocTable, ParaStyle, RunStyle } from "~/lib/docx/parse";

/*
 * CSS for the Word model. Sizes stay in points so the page matches the
 * printed document (1 pt = 1/72 in; the browser renders 96 px per inch).
 */

export const PX_PER_PT = 96 / 72;

/** Fallbacks with the same metrics where available (Carlito = Calibri, Caladea = Cambria). */
const FONT_STACKS: Record<string, string> = {
	calibri: 'Calibri, Carlito, "Segoe UI", Arial, sans-serif',
	"calibri light": '"Calibri Light", Calibri, Carlito, "Segoe UI", Arial, sans-serif',
	cambria: 'Cambria, Caladea, Georgia, "Times New Roman", serif',
	arial: "Arial, Helvetica, sans-serif",
	"times new roman": '"Times New Roman", Times, serif',
	symbol: "Symbol, sans-serif",
};

export const fontFamily = (font?: string) =>
	font ? FONT_STACKS[font.toLowerCase()] ?? `"${font}", Calibri, Carlito, Arial, sans-serif` : FONT_STACKS.calibri;

/** Word's single line height as a multiple of the font size (ascent + descent + line gap). */
const LINE_FACTORS: Record<string, number> = {
	calibri: 1.2207,
	"calibri light": 1.2207,
	cambria: 1.1719,
	arial: 1.1499,
	"times new roman": 1.1499,
};

const lineFactor = (font?: string) => LINE_FACTORS[font?.toLowerCase() ?? "calibri"] ?? 1.2;

export function runCss(style: RunStyle): CSSProperties {
	const decorations = [style.underline && "underline", style.strike && "line-through"].filter(Boolean).join(" ");
	return {
		fontFamily: fontFamily(style.font),
		fontSize: style.sizePt ? `${style.sizePt}pt` : undefined,
		fontWeight: style.bold ? 700 : 400,
		fontStyle: style.italic ? "italic" : "normal",
		textDecoration: decorations || "none",
		color: style.color ?? "#000000",
		textTransform: style.caps ? "uppercase" : undefined,
	};
}

export const borderCss = (b?: Border) => (b ? `${Math.max(b.widthPt, 0.5)}pt solid ${b.color}` : undefined);

export function lineHeight(style: ParaStyle): string | number {
	const line = style.line;
	if (line.kind === "multiple") return line.value * lineFactor(style.markRun.font);
	return `${line.pt}pt`;
}

/**
 * Outer box of a paragraph: space before/after, indents and alignment.
 *
 * Space before/after are margins: like Word, the space between two
 * paragraphs is the larger of the first one's "after" and the second one's
 * "before" (CSS margins collapse the same way). Contextual spacing drops the
 * space between paragraphs of the same style.
 */
export function paragraphCss(
	style: ParaStyle,
	neighbours: { prevSame: boolean; nextSame: boolean },
	textSizePt?: number,
): CSSProperties {
	const before = style.contextualSpacing && neighbours.prevSame ? 0 : style.beforePt;
	const after = style.contextualSpacing && neighbours.nextSame ? 0 : style.afterPt;
	return {
		position: "relative",
		marginTop: `${before}pt`,
		marginBottom: `${after}pt`,
		paddingLeft: `${style.leftPt}pt`,
		paddingRight: `${style.rightPt}pt`,
		textAlign: style.align,
		textIndent: style.marker ? undefined : `${style.firstLinePt}pt`,
		lineHeight: lineHeight(style),
		fontFamily: fontFamily(style.markRun.font),
		// Word sizes a line by its text; the paragraph mark only sizes empty paragraphs.
		fontSize: `${textSizePt ?? style.markRun.sizePt ?? 11}pt`,
		color: style.markRun.color ?? "#000000",
		background: style.shading,
		whiteSpace: "pre-wrap",
		overflowWrap: "anywhere",
	};
}

/** Inner box: paragraph borders sit between the text and the space after. */
export function paragraphBorderCss(style: ParaStyle): CSSProperties | null {
	if (!style.borderBottom && !style.borderTop) return null;
	return {
		borderBottom: borderCss(style.borderBottom),
		paddingBottom: style.borderBottom ? `${style.borderBottom.spacePt}pt` : undefined,
		borderTop: borderCss(style.borderTop),
		paddingTop: style.borderTop ? `${style.borderTop.spacePt}pt` : undefined,
	};
}

/** Bullet / number in the hanging indent of a list paragraph. */
export function markerCss(style: ParaStyle): CSSProperties {
	const hanging = Math.max(-style.firstLinePt, 12);
	return {
		position: "absolute",
		left: `${style.leftPt - hanging}pt`,
		width: `${hanging}pt`,
		textIndent: 0,
		fontFamily: style.marker?.font ? fontFamily(style.marker.font) : undefined,
		userSelect: "none",
	};
}

export type CellBorderSides = { top?: string; left?: string; right?: string; bottom?: string };

/**
 * Borders of one cell, drawn once per line: every cell draws its top and left
 * edge, the last column its right edge and the last row its bottom edge.
 */
export function cellBorders(table: DocTable, row: number, col: number, lastRow: boolean, lastCol: boolean): CellBorderSides {
	const b = table.borders;
	return {
		top: borderCss(row === 0 ? b.top : b.insideH),
		left: borderCss(col === 0 ? b.left : b.insideV),
		right: lastCol ? borderCss(b.right) : undefined,
		bottom: lastRow ? borderCss(b.bottom) : undefined,
	};
}
