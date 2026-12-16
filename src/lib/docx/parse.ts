/*
 * Reads a generated BRD / SRS Word file (.docx) into a small layout model:
 * page setup, header and footer, and the body as paragraphs and tables with
 * their resolved formatting (style chain + direct formatting).
 *
 * The model covers what the RAISE backend's Word export uses: paragraph
 * styles, runs (bold, italic, underline, colour, size, font), bullet lists,
 * tables with cell widths, shading and borders, inline images, page breaks
 * and the PAGE / NUMPAGES fields in the footer. Anything else in a paragraph
 * is kept as plain text, so nothing in the file is dropped from the view.
 *
 * Units: lengths are kept in points (pt); 1 pt = 20 twips, 1 px = 0.75 pt.
 */

import { readZip, type ZipArchive } from "./zip";

const W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const R_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const A_NS = "http://schemas.openxmlformats.org/drawingml/2006/main";
const WP_NS = "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing";

export type RunStyle = {
	bold?: boolean;
	italic?: boolean;
	underline?: boolean;
	strike?: boolean;
	caps?: boolean;
	/** "#RRGGBB" */
	color?: string;
	sizePt?: number;
	font?: string;
};

export type Border = { widthPt: number; color: string; spacePt: number };

export type ParaStyle = {
	styleId: string;
	align: "left" | "center" | "right" | "justify";
	beforePt: number;
	afterPt: number;
	/** Line height: a multiple of the font's line, or an exact/minimum height in pt. */
	line: { kind: "multiple"; value: number } | { kind: "exact" | "atLeast"; pt: number };
	leftPt: number;
	rightPt: number;
	/** Positive: first-line indent; negative: hanging indent. */
	firstLinePt: number;
	keepNext: boolean;
	contextualSpacing: boolean;
	pageBreakBefore: boolean;
	borderBottom?: Border;
	borderTop?: Border;
	shading?: string;
	/** Bullet or number shown before the text (lists). */
	marker?: { text: string; font?: string };
	/** Run formatting of the paragraph mark (used for empty paragraphs). */
	markRun: RunStyle;
};

export type Run =
	| { kind: "text"; text: string; style: RunStyle }
	| { kind: "field"; field: "PAGE" | "NUMPAGES"; style: RunStyle }
	| { kind: "image"; src: string; widthPt: number; heightPt: number; name: string };

export type DocParagraph = {
	kind: "paragraph";
	style: ParaStyle;
	runs: Run[];
	/** The paragraph contains a page break; following content starts on a new page. */
	pageBreak: boolean;
	/** Plain text of the paragraph (tabs as "\t", line breaks as "\n"). */
	text: string;
	/** Formatting of the text runs, used for text typed into this paragraph. */
	textStyle: RunStyle;
};

export type DocCell = {
	paragraphs: DocParagraph[];
	widthPt?: number;
	fill?: string;
	gridSpan: number;
	vAlign: "top" | "center" | "bottom";
	text: string;
};

export type DocRow = { cells: DocCell[]; header: boolean; cantSplit: boolean };

export type CellBorders = {
	top?: Border;
	bottom?: Border;
	left?: Border;
	right?: Border;
	insideH?: Border;
	insideV?: Border;
};

export type DocTable = {
	kind: "table";
	rows: DocRow[];
	align: "left" | "center" | "right";
	gridPt: number[];
	borders: CellBorders;
	cellMarginPt: { top: number; bottom: number; left: number; right: number };
};

export type DocBlock = DocParagraph | DocTable;

export type PageSetup = {
	widthPt: number;
	heightPt: number;
	marginTopPt: number;
	marginBottomPt: number;
	marginLeftPt: number;
	marginRightPt: number;
	headerPt: number;
	footerPt: number;
};

export type DocxDocument = {
	page: PageSetup;
	header: DocParagraph[];
	footer: DocParagraph[];
	body: DocBlock[];
	/** Object URLs created for images; revoke with `disposeDocx`. */
	objectUrls: string[];
};

// ---------------------------------------------------------------------------
// XML helpers
// ---------------------------------------------------------------------------

const kids = (el: Element | null | undefined, name?: string, ns = W_NS): Element[] => {
	if (!el) return [];
	const out: Element[] = [];
	for (const child of Array.from(el.children)) {
		if (child.namespaceURI === ns && (!name || child.localName === name)) out.push(child);
	}
	return out;
};

const kid = (el: Element | null | undefined, name: string, ns = W_NS) => kids(el, name, ns)[0] ?? null;

const attr = (el: Element | null | undefined, name: string, ns = W_NS) =>
	el ? el.getAttributeNS(ns, name) ?? el.getAttribute(`w:${name}`) : null;

const num = (value: string | null | undefined, fallback = 0) => {
	const n = Number(value);
	return value != null && value !== "" && Number.isFinite(n) ? n : fallback;
};

/** OOXML on/off values: present = on unless val is false / 0 / off. */
const onOff = (el: Element | null) => {
	if (!el) return undefined;
	const v = attr(el, "val");
	return !(v === "false" || v === "0" || v === "off" || v === "none");
};

const twipsToPt = (twips: number) => twips / 20;

const parseXml = (text: string) => {
	const doc = new DOMParser().parseFromString(text, "application/xml");
	if (doc.getElementsByTagName("parsererror").length) {
		throw new Error("The Word document contains invalid XML.");
	}
	return doc;
};

const colorOf = (value: string | null) =>
	value && /^[0-9a-f]{6}$/i.test(value) ? `#${value.toUpperCase()}` : value === "auto" ? "#000000" : undefined;

function borderOf(el: Element | null): Border | undefined {
	if (!el) return undefined;
	const val = attr(el, "val");
	if (!val || val === "nil" || val === "none") return undefined;
	return {
		widthPt: num(attr(el, "sz"), 4) / 8,
		color: colorOf(attr(el, "color")) ?? "#000000",
		spacePt: num(attr(el, "space"), 0),
	};
}

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------

type PartialPara = Partial<Omit<ParaStyle, "markRun" | "styleId">> & { numId?: string; ilvl?: number };

type StyleDef = {
	id: string;
	type: string;
	basedOn?: string;
	ppr: PartialPara;
	rpr: RunStyle;
	tblBorders?: CellBorders;
	tblCellMar?: Partial<DocTable["cellMarginPt"]>;
};

type Theme = { major?: string; minor?: string };

function readRunProps(rpr: Element | null, theme: Theme): RunStyle {
	const out: RunStyle = {};
	if (!rpr) return out;
	const b = onOff(kid(rpr, "b"));
	if (b !== undefined) out.bold = b;
	const i = onOff(kid(rpr, "i"));
	if (i !== undefined) out.italic = i;
	const u = kid(rpr, "u");
	if (u) out.underline = attr(u, "val") !== "none";
	const strike = onOff(kid(rpr, "strike"));
	if (strike !== undefined) out.strike = strike;
	const caps = onOff(kid(rpr, "caps"));
	if (caps !== undefined) out.caps = caps;
	const color = colorOf(attr(kid(rpr, "color"), "val"));
	if (color) out.color = color;
	const sz = attr(kid(rpr, "sz"), "val");
	if (sz) out.sizePt = num(sz) / 2;
	const fonts = kid(rpr, "rFonts");
	if (fonts) {
		// A theme font takes precedence over an explicit font name in Word.
		const themeRef = attr(fonts, "asciiTheme");
		const themed = themeRef?.startsWith("major") ? theme.major : themeRef?.startsWith("minor") ? theme.minor : undefined;
		const font = themed ?? attr(fonts, "ascii") ?? attr(fonts, "hAnsi");
		if (font) out.font = font;
	}
	return out;
}

function readParaProps(ppr: Element | null): PartialPara {
	const out: PartialPara = {};
	if (!ppr) return out;
	const jc = attr(kid(ppr, "jc"), "val");
	if (jc) {
		out.align =
			jc === "center" ? "center" : jc === "right" || jc === "end" ? "right" : jc === "both" || jc === "distribute" ? "justify" : "left";
	}
	const spacing = kid(ppr, "spacing");
	if (spacing) {
		const before = attr(spacing, "before");
		const after = attr(spacing, "after");
		if (before != null) out.beforePt = twipsToPt(num(before));
		if (after != null) out.afterPt = twipsToPt(num(after));
		const line = attr(spacing, "line");
		if (line != null) {
			const rule = attr(spacing, "lineRule") ?? "auto";
			out.line =
				rule === "auto"
					? { kind: "multiple", value: num(line, 240) / 240 }
					: { kind: rule === "exact" ? "exact" : "atLeast", pt: twipsToPt(num(line)) };
		}
	}
	const ind = kid(ppr, "ind");
	if (ind) {
		const left = attr(ind, "left") ?? attr(ind, "start");
		const right = attr(ind, "right") ?? attr(ind, "end");
		if (left != null) out.leftPt = twipsToPt(num(left));
		if (right != null) out.rightPt = twipsToPt(num(right));
		const hanging = attr(ind, "hanging");
		const first = attr(ind, "firstLine");
		if (hanging != null) out.firstLinePt = -twipsToPt(num(hanging));
		else if (first != null) out.firstLinePt = twipsToPt(num(first));
	}
	const keepNext = onOff(kid(ppr, "keepNext"));
	if (keepNext !== undefined) out.keepNext = keepNext;
	const contextual = onOff(kid(ppr, "contextualSpacing"));
	if (contextual !== undefined) out.contextualSpacing = contextual;
	const pbb = onOff(kid(ppr, "pageBreakBefore"));
	if (pbb !== undefined) out.pageBreakBefore = pbb;
	const pbdr = kid(ppr, "pBdr");
	if (pbdr) {
		const bottom = borderOf(kid(pbdr, "bottom"));
		const top = borderOf(kid(pbdr, "top"));
		if (bottom) out.borderBottom = bottom;
		if (top) out.borderTop = top;
	}
	const shd = colorOf(attr(kid(ppr, "shd"), "fill"));
	if (shd) out.shading = shd;
	const numPr = kid(ppr, "numPr");
	if (numPr) {
		const numId = attr(kid(numPr, "numId"), "val");
		if (numId) out.numId = numId;
		const ilvl = attr(kid(numPr, "ilvl"), "val");
		if (ilvl) out.ilvl = num(ilvl);
	}
	return out;
}

function readBorders(el: Element | null): CellBorders {
	const out: CellBorders = {};
	if (!el) return out;
	for (const side of ["top", "bottom", "left", "right", "insideH", "insideV"] as const) {
		const alias = side === "left" ? "start" : side === "right" ? "end" : side;
		const b = borderOf(kid(el, side) ?? kid(el, alias));
		if (b) out[side] = b;
	}
	return out;
}

function readCellMargins(el: Element | null): Partial<DocTable["cellMarginPt"]> {
	const out: Partial<DocTable["cellMarginPt"]> = {};
	if (!el) return out;
	for (const side of ["top", "bottom", "left", "right"] as const) {
		const alias = side === "left" ? "start" : side === "right" ? "end" : side;
		const m = kid(el, side) ?? kid(el, alias);
		if (m) out[side] = twipsToPt(num(attr(m, "w")));
	}
	return out;
}

type Numbering = Map<string, Map<number, { text: string; font?: string; ppr: PartialPara }>>;

function readNumbering(xml: string | null, theme: Theme): Numbering {
	const out: Numbering = new Map();
	if (!xml) return out;
	const root = parseXml(xml).documentElement;
	const abstracts = new Map<string, Element>();
	for (const a of kids(root, "abstractNum")) abstracts.set(attr(a, "abstractNumId") ?? "", a);
	for (const n of kids(root, "num")) {
		const abstract = abstracts.get(attr(kid(n, "abstractNumId"), "val") ?? "");
		if (!abstract) continue;
		const levels = new Map<number, { text: string; font?: string; ppr: PartialPara }>();
		for (const lvl of kids(abstract, "lvl")) {
			const fmt = attr(kid(lvl, "numFmt"), "val");
			let text = attr(kid(lvl, "lvlText"), "val") ?? "";
			const font = readRunProps(kid(lvl, "rPr"), theme).font;
			if (fmt === "bullet") {
				// Symbol-font private-use bullets (U+F0B7 etc.) shown as their Unicode equivalents.
				const code = text.charCodeAt(0);
				text = code === 0xf0b7 || code === 0xf0a7 ? "•" : code === 0xf06f ? "o" : code === 0xf0d8 ? "➢" : text || "•";
			}
			levels.set(num(attr(lvl, "ilvl")), { text, font: fmt === "bullet" ? undefined : font, ppr: readParaProps(kid(lvl, "pPr")) });
		}
		out.set(attr(n, "numId") ?? "", levels);
	}
	return out;
}

class StyleSheet {
	private styles = new Map<string, StyleDef>();
	private defaultPara: PartialPara = {};
	private defaultRun: RunStyle = {};
	readonly defaultParaStyleId: string;
	readonly defaultTableStyleId: string | null;

	constructor(
		xml: string | null,
		readonly theme: Theme,
		readonly numbering: Numbering,
	) {
		let defaultPara = "Normal";
		let defaultTable: string | null = null;
		if (xml) {
			const root = parseXml(xml).documentElement;
			const defaults = kid(root, "docDefaults");
			this.defaultRun = readRunProps(kid(kid(defaults, "rPrDefault"), "rPr"), theme);
			this.defaultPara = readParaProps(kid(kid(defaults, "pPrDefault"), "pPr"));
			for (const s of kids(root, "style")) {
				const id = attr(s, "styleId") ?? "";
				const type = attr(s, "type") ?? "paragraph";
				const tblPr = kid(s, "tblPr");
				this.styles.set(id, {
					id,
					type,
					basedOn: attr(kid(s, "basedOn"), "val") ?? undefined,
					ppr: readParaProps(kid(s, "pPr")),
					rpr: readRunProps(kid(s, "rPr"), theme),
					tblBorders: tblPr ? readBorders(kid(tblPr, "tblBorders")) : undefined,
					tblCellMar: tblPr ? readCellMargins(kid(tblPr, "tblCellMar")) : undefined,
				});
				if (attr(s, "default") === "1" || attr(s, "default") === "true") {
					if (type === "paragraph") defaultPara = id;
					if (type === "table") defaultTable = id;
				}
			}
		}
		this.defaultParaStyleId = defaultPara;
		this.defaultTableStyleId = defaultTable;
	}

	/** Style chain from the root ancestor down to the style itself. */
	chain(id: string | null | undefined): StyleDef[] {
		const out: StyleDef[] = [];
		const seen = new Set<string>();
		let current = id ? this.styles.get(id) : undefined;
		while (current && !seen.has(current.id)) {
			seen.add(current.id);
			out.unshift(current);
			current = current.basedOn ? this.styles.get(current.basedOn) : undefined;
		}
		return out;
	}

	table(id: string | null) {
		const borders: CellBorders = {};
		const margins: DocTable["cellMarginPt"] = { top: 0, bottom: 0, left: 5.4, right: 5.4 };
		let ppr: PartialPara = {};
		let rpr: RunStyle = {};
		for (const s of this.chain(id ?? this.defaultTableStyleId)) {
			Object.assign(borders, s.tblBorders);
			Object.assign(margins, s.tblCellMar);
			ppr = { ...ppr, ...s.ppr };
			rpr = { ...rpr, ...s.rpr };
		}
		return { borders, margins, ppr, rpr };
	}

	paragraph(
		styleId: string | null,
		direct: PartialPara,
		tableStyle: { ppr: PartialPara; rpr: RunStyle } | null,
	): { para: PartialPara; run: RunStyle; styleId: string } {
		const id = styleId && this.styles.has(styleId) ? styleId : this.defaultParaStyleId;
		let para: PartialPara = { ...this.defaultPara };
		let run: RunStyle = { ...this.defaultRun };
		const chain = this.chain(id);
		const applyChain = (defs: StyleDef[]) => {
			for (const s of defs) {
				para = { ...para, ...s.ppr };
				run = { ...run, ...s.rpr };
			}
		};
		if (tableStyle) {
			// Word: table-style paragraph formatting overrides the default
			// paragraph style (Normal), but not other paragraph styles.
			const isDefault = id === this.defaultParaStyleId;
			if (isDefault) {
				applyChain(chain);
				para = { ...para, ...tableStyle.ppr };
				run = { ...run, ...tableStyle.rpr };
			} else {
				para = { ...para, ...tableStyle.ppr };
				run = { ...run, ...tableStyle.rpr };
				applyChain(chain);
			}
		} else {
			applyChain(chain);
		}
		// Numbering defined by the style or directly.
		const numId = direct.numId ?? para.numId;
		const ilvl = direct.ilvl ?? para.ilvl ?? 0;
		if (numId && numId !== "0") {
			const level = this.numbering.get(numId)?.get(ilvl);
			if (level) {
				para = { ...para, ...level.ppr };
				para.marker = { text: level.text, font: level.font };
			}
		}
		para = { ...para, ...direct };
		return { para, run, styleId: id };
	}

	runStyle(rStyleId: string | null): RunStyle {
		let run: RunStyle = {};
		for (const s of this.chain(rStyleId)) run = { ...run, ...s.rpr };
		return run;
	}
}

function finishParaStyle(p: PartialPara, styleId: string, markRun: RunStyle): ParaStyle {
	return {
		styleId,
		align: p.align ?? "left",
		beforePt: p.beforePt ?? 0,
		afterPt: p.afterPt ?? 0,
		line: p.line ?? { kind: "multiple", value: 1 },
		leftPt: p.leftPt ?? 0,
		rightPt: p.rightPt ?? 0,
		firstLinePt: p.firstLinePt ?? 0,
		keepNext: !!p.keepNext,
		contextualSpacing: !!p.contextualSpacing,
		pageBreakBefore: !!p.pageBreakBefore,
		borderBottom: p.borderBottom,
		borderTop: p.borderTop,
		shading: p.shading,
		marker: p.marker,
		markRun,
	};
}

// ---------------------------------------------------------------------------
// Body
// ---------------------------------------------------------------------------

type Context = {
	zip: ZipArchive;
	styles: StyleSheet;
	/** Relationship id → target path inside the archive, per part. */
	rels: Map<string, string>;
	objectUrls: string[];
	images: Map<string, string>;
};

const MIME: Record<string, string> = {
	png: "image/png",
	jpg: "image/jpeg",
	jpeg: "image/jpeg",
	gif: "image/gif",
	bmp: "image/bmp",
	svg: "image/svg+xml",
	emf: "image/emf",
	wmf: "image/wmf",
};

async function imageUrl(ctx: Context, relId: string): Promise<string | null> {
	const target = ctx.rels.get(relId);
	if (!target) return null;
	const cached = ctx.images.get(target);
	if (cached) return cached;
	const data = await ctx.zip.bytes(target);
	if (!data) return null;
	const ext = target.split(".").pop()?.toLowerCase() ?? "";
	const url = URL.createObjectURL(new Blob([data], { type: MIME[ext] ?? "application/octet-stream" }));
	ctx.objectUrls.push(url);
	ctx.images.set(target, url);
	return url;
}

async function readParagraph(
	p: Element,
	ctx: Context,
	tableStyle: { ppr: PartialPara; rpr: RunStyle } | null,
): Promise<DocParagraph> {
	const ppr = kid(p, "pPr");
	const direct = readParaProps(ppr);
	const { para, run: baseRun, styleId } = ctx.styles.paragraph(attr(kid(ppr, "pStyle"), "val"), direct, tableStyle);
	const markRun = { ...baseRun, ...readRunProps(kid(ppr, "rPr"), ctx.styles.theme) };

	const runs: Run[] = [];
	let pageBreak = false;
	let fieldDepth = 0;
	let pendingField: "PAGE" | "NUMPAGES" | null = null;
	let skippingResult = false;
	let textStyle: RunStyle | null = null;

	const pushText = (text: string, style: RunStyle) => {
		const last = runs[runs.length - 1];
		if (last?.kind === "text" && JSON.stringify(last.style) === JSON.stringify(style)) last.text += text;
		else runs.push({ kind: "text", text, style });
	};

	const readRun = async (r: Element) => {
		const rpr = kid(r, "rPr");
		const style: RunStyle = {
			...baseRun,
			...ctx.styles.runStyle(attr(kid(rpr, "rStyle"), "val")),
			...readRunProps(rpr, ctx.styles.theme),
		};
		for (const child of Array.from(r.children)) {
			if (child.namespaceURI === W_NS) {
				switch (child.localName) {
					case "fldChar": {
						const type = attr(child, "fldCharType");
						if (type === "begin") fieldDepth++;
						else if (type === "separate") skippingResult = !!pendingField;
						else if (type === "end") {
							fieldDepth = Math.max(0, fieldDepth - 1);
							if (pendingField) runs.push({ kind: "field", field: pendingField, style });
							pendingField = null;
							skippingResult = false;
						}
						break;
					}
					case "instrText": {
						const instr = (child.textContent ?? "").trim().split(/\s+/)[0]?.toUpperCase();
						if (instr === "PAGE" || instr === "NUMPAGES") pendingField = instr;
						break;
					}
					case "t":
						if (!skippingResult) {
							pushText(child.textContent ?? "", style);
							textStyle ??= style;
						}
						break;
					case "tab":
						if (!skippingResult) pushText("\t", style);
						break;
					case "br":
					case "cr":
						if (attr(child, "type") === "page") pageBreak = true;
						else if (!skippingResult) pushText("\n", style);
						break;
					case "noBreakHyphen":
						pushText("‑", style);
						break;
					case "sym": {
						const code = parseInt(attr(child, "char") ?? "", 16);
						if (Number.isFinite(code)) pushText(String.fromCharCode(code >= 0xf000 ? code - 0xf000 : code), style);
						break;
					}
					case "drawing":
						await readDrawing(child, ctx, runs);
						break;
				}
			}
		}
	};

	const walk = async (el: Element) => {
		for (const child of Array.from(el.children)) {
			if (child.namespaceURI !== W_NS) continue;
			if (child.localName === "r") await readRun(child);
			else if (["hyperlink", "smartTag", "ins", "sdt", "sdtContent", "fldSimple"].includes(child.localName)) {
				await walk(child);
			}
		}
	};
	await walk(p);

	const text = runs.map((r) => (r.kind === "text" ? r.text : "")).join("");
	return {
		kind: "paragraph",
		style: finishParaStyle(para, styleId, markRun),
		runs,
		pageBreak: pageBreak || false,
		text,
		textStyle: textStyle ?? markRun,
	};
}

async function readDrawing(drawing: Element, ctx: Context, runs: Run[]) {
	const container = kid(drawing, "inline", WP_NS) ?? kid(drawing, "anchor", WP_NS);
	if (!container) return;
	const extent = kid(container, "extent", WP_NS);
	const blip = container.getElementsByTagNameNS(A_NS, "blip")[0];
	const relId = blip?.getAttributeNS(R_NS, "embed");
	if (!relId) return;
	const src = await imageUrl(ctx, relId);
	if (!src) return;
	const emuToPt = (emu: number) => emu / 12700;
	const name = container.getElementsByTagNameNS("http://schemas.openxmlformats.org/drawingml/2006/picture", "cNvPr")[0]?.getAttribute("name") ?? "Image";
	runs.push({
		kind: "image",
		src,
		widthPt: emuToPt(num(extent?.getAttribute("cx"), 0)),
		heightPt: emuToPt(num(extent?.getAttribute("cy"), 0)),
		name,
	});
}

async function readTable(tbl: Element, ctx: Context): Promise<DocTable> {
	const tblPr = kid(tbl, "tblPr");
	const tableStyle = ctx.styles.table(attr(kid(tblPr, "tblStyle"), "val"));
	const borders = { ...tableStyle.borders, ...readBorders(kid(tblPr, "tblBorders")) };
	const margins = { ...tableStyle.margins, ...readCellMargins(kid(tblPr, "tblCellMar")) };
	const jc = attr(kid(tblPr, "jc"), "val");
	const gridPt = kids(kid(tbl, "tblGrid"), "gridCol").map((c) => twipsToPt(num(attr(c, "w"))));

	const rows: DocRow[] = [];
	for (const tr of kids(tbl, "tr")) {
		const trPr = kid(tr, "trPr");
		const cells: DocCell[] = [];
		for (const tc of kids(tr, "tc")) {
			const tcPr = kid(tc, "tcPr");
			const tcW = kid(tcPr, "tcW");
			const widthType = attr(tcW, "type");
			const paragraphs: DocParagraph[] = [];
			for (const child of Array.from(tc.children)) {
				if (child.namespaceURI === W_NS && child.localName === "p") {
					paragraphs.push(await readParagraph(child, ctx, tableStyle));
				}
			}
			const vAlign = attr(kid(tcPr, "vAlign"), "val");
			cells.push({
				paragraphs,
				widthPt: tcW && (widthType === "dxa" || !widthType) ? twipsToPt(num(attr(tcW, "w"))) : undefined,
				fill: colorOf(attr(kid(tcPr, "shd"), "fill")),
				gridSpan: num(attr(kid(tcPr, "gridSpan"), "val"), 1),
				vAlign: vAlign === "center" ? "center" : vAlign === "bottom" ? "bottom" : "top",
				text: paragraphs.map((p) => p.text).join("\n"),
			});
		}
		rows.push({ cells, header: !!onOff(kid(trPr, "tblHeader")), cantSplit: !!onOff(kid(trPr, "cantSplit")) });
	}

	return {
		kind: "table",
		rows,
		align: jc === "center" ? "center" : jc === "right" || jc === "end" ? "right" : "left",
		gridPt,
		borders,
		cellMarginPt: margins,
	};
}

async function readRels(zip: ZipArchive, part: string): Promise<Map<string, string>> {
	const dir = part.slice(0, part.lastIndexOf("/") + 1);
	const relsPath = `${dir}_rels/${part.slice(dir.length)}.rels`;
	const xml = await zip.text(relsPath);
	const map = new Map<string, string>();
	if (!xml) return map;
	for (const rel of Array.from(parseXml(xml).documentElement.children)) {
		const id = rel.getAttribute("Id");
		const target = rel.getAttribute("Target");
		if (!id || !target || rel.getAttribute("TargetMode") === "External") continue;
		map.set(id, normalisePath(target.startsWith("/") ? target.slice(1) : dir + target));
	}
	return map;
}

function normalisePath(path: string) {
	const out: string[] = [];
	for (const part of path.split("/")) {
		if (part === "..") out.pop();
		else if (part && part !== ".") out.push(part);
	}
	return out.join("/");
}

async function readParagraphPart(zip: ZipArchive, path: string, styles: StyleSheet, objectUrls: string[]) {
	const xml = await zip.text(path);
	if (!xml) return [];
	const ctx: Context = { zip, styles, rels: await readRels(zip, path), objectUrls, images: new Map() };
	const out: DocParagraph[] = [];
	for (const p of kids(parseXml(xml).documentElement, "p")) out.push(await readParagraph(p, ctx, null));
	return out;
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

export async function parseDocx(file: Blob | ArrayBuffer): Promise<DocxDocument> {
	const zip = await readZip(file);
	const documentPath = "word/document.xml";
	const documentXml = await zip.text(documentPath);
	if (!documentXml) throw new Error("The Word document has no main document part.");

	const themeXml = await zip.text("word/theme/theme1.xml");
	const theme: Theme = {};
	if (themeXml) {
		const t = parseXml(themeXml);
		const latin = (tag: string) => t.getElementsByTagNameNS(A_NS, tag)[0]?.getElementsByTagNameNS(A_NS, "latin")[0]?.getAttribute("typeface") || undefined;
		theme.major = latin("majorFont");
		theme.minor = latin("minorFont");
	}

	const numbering = readNumbering(await zip.text("word/numbering.xml"), theme);
	const styles = new StyleSheet(await zip.text("word/styles.xml"), theme, numbering);
	const objectUrls: string[] = [];
	const rels = await readRels(zip, documentPath);
	const ctx: Context = { zip, styles, rels, objectUrls, images: new Map() };

	const body = kid(parseXml(documentXml).documentElement, "body");
	const blocks: DocBlock[] = [];
	for (const child of kids(body)) {
		if (child.localName === "p") blocks.push(await readParagraph(child, ctx, null));
		else if (child.localName === "tbl") blocks.push(await readTable(child, ctx));
		else if (child.localName === "sdt") {
			for (const inner of kids(kid(child, "sdtContent"))) {
				if (inner.localName === "p") blocks.push(await readParagraph(inner, ctx, null));
				else if (inner.localName === "tbl") blocks.push(await readTable(inner, ctx));
			}
		}
	}

	// Page setup: the body's final section properties.
	const sectPr = kid(body, "sectPr");
	const pgSz = kid(sectPr, "pgSz");
	const pgMar = kid(sectPr, "pgMar");
	const page: PageSetup = {
		widthPt: twipsToPt(num(attr(pgSz, "w"), 12240)),
		heightPt: twipsToPt(num(attr(pgSz, "h"), 15840)),
		marginTopPt: twipsToPt(Math.abs(num(attr(pgMar, "top"), 1440))),
		marginBottomPt: twipsToPt(Math.abs(num(attr(pgMar, "bottom"), 1440))),
		marginLeftPt: twipsToPt(num(attr(pgMar, "left"), 1440)),
		marginRightPt: twipsToPt(num(attr(pgMar, "right"), 1440)),
		headerPt: twipsToPt(num(attr(pgMar, "header"), 720)),
		footerPt: twipsToPt(num(attr(pgMar, "footer"), 720)),
	};

	const partFor = (type: "header" | "footer") => {
		const ref =
			kids(sectPr, `${type}Reference`).find((r) => attr(r, "type") === "default") ??
			kids(sectPr, `${type}Reference`)[0];
		const id = ref?.getAttributeNS(R_NS, "id");
		return id ? rels.get(id) : undefined;
	};
	const headerPath = partFor("header");
	const footerPath = partFor("footer");

	return {
		page,
		header: headerPath ? await readParagraphPart(zip, headerPath, styles, objectUrls) : [],
		footer: footerPath ? await readParagraphPart(zip, footerPath, styles, objectUrls) : [],
		body: blocks,
		objectUrls,
	};
}

export function disposeDocx(doc: DocxDocument | null | undefined) {
	for (const url of doc?.objectUrls ?? []) URL.revokeObjectURL(url);
}
