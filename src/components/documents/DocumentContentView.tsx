import { Fragment } from "react";

import { cn } from "~/lib/utils";
import {
	DOCUMENT_CONTROL_KEY,
	classifyArray,
	isKeyValueObject,
	isPlainObject,
	isPrimitive,
	numberSections,
	parseBold,
	sectionId,
	toText,
	type DocContent,
	type JsonObject,
	type JsonPrimitive,
	type JsonValue,
	type Path,
} from "~/lib/document-content";

/** Text with **bold** markup (the only formatting the Word export supports). */
export function RichText({ text, className }: { text: string; className?: string }) {
	return (
		<span className={cn("whitespace-pre-line", className)}>
			{parseBold(text).map((part, i) =>
				part.bold ? (
					<strong key={i} className="font-semibold text-foreground">
						{part.text}
					</strong>
				) : (
					<Fragment key={i}>{part.text}</Fragment>
				),
			)}
		</span>
	);
}

const PrimitiveText = ({ value }: { value: JsonPrimitive }) => {
	const text = toText(value);
	return text ? <RichText text={text} /> : <span className="text-muted-foreground">—</span>;
};

function KeyValueGrid({ value }: { value: JsonObject }) {
	return (
		<dl className="grid grid-cols-1 gap-x-6 gap-y-3 rounded-lg border border-raise-border/80 bg-raise-ivory/60 p-4 sm:grid-cols-[minmax(8rem,auto)_1fr]">
			{Object.entries(value).map(([key, item]) => (
				<Fragment key={key}>
					<dt className="text-xs font-semibold uppercase tracking-wider text-muted-foreground sm:pt-0.5">
						{key}
					</dt>
					<dd className="text-[15px] leading-7 text-foreground">
						<PrimitiveText value={item as JsonPrimitive} />
					</dd>
				</Fragment>
			))}
		</dl>
	);
}

function BulletList({ items }: { items: JsonValue[] }) {
	if (items.length === 0) return <p className="text-sm italic text-muted-foreground">No items.</p>;
	return (
		<ul className="list-disc space-y-1.5 pl-6 text-[15px] leading-7 marker:text-raise-gold">
			{items.map((item, i) => (
				<li key={i} className="pl-1">
					<PrimitiveText value={item as JsonPrimitive} />
				</li>
			))}
		</ul>
	);
}

function DataTableView({ rows, columns }: { rows: JsonObject[]; columns: string[] }) {
	return (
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
					</tr>
				</thead>
				<tbody>
					{rows.map((row, i) => (
						<tr key={i} className="align-top even:bg-raise-ivory/50">
							{columns.map((column) => (
								<td key={column} className="border-b border-raise-border/50 px-3 py-2.5 leading-6">
									<PrimitiveText value={(row[column] ?? "") as JsonPrimitive} />
								</td>
							))}
						</tr>
					))}
				</tbody>
			</table>
		</div>
	);
}

/** Requirement-style records: an ID / title line, then every field. */
function RecordList({ rows, fields }: { rows: JsonObject[]; fields: string[] }) {
	const idField = fields.find((f) => /^(id|ref|reference)$/i.test(f));
	const titleField = fields.find((f) => /^(title|name|requirement|feature|epic)$/i.test(f));
	return (
		<div className="flex flex-col gap-3">
			{rows.map((row, i) => (
				<article key={i} className="rounded-lg border border-raise-border/80 bg-card p-4">
					{(idField || titleField) && (
						<header className="mb-3 flex flex-wrap items-baseline gap-2 border-b border-raise-border/60 pb-2">
							{idField && row[idField] !== undefined && (
								<span className="rounded bg-raise-surface px-1.5 py-0.5 font-mono text-xs font-semibold text-primary">
									{toText(row[idField] as JsonPrimitive)}
								</span>
							)}
							{titleField && isPrimitive(row[titleField]) && (
								<span className="font-display text-[15px] font-semibold text-foreground">
									<RichText text={toText(row[titleField] as JsonPrimitive)} />
								</span>
							)}
						</header>
					)}
					<dl className="grid grid-cols-1 gap-x-5 gap-y-2.5 sm:grid-cols-[minmax(7.5rem,auto)_1fr]">
						{fields
							.filter((f) => f !== idField && f !== titleField && row[f] !== undefined)
							.map((field) => (
								<Fragment key={field}>
									<dt className="text-xs font-semibold uppercase tracking-wider text-muted-foreground sm:pt-1">
										{field}
									</dt>
									<dd className="min-w-0 text-[15px] leading-7">
										<ValueView value={row[field]} level={4} path={[]} idPrefix="" compact />
									</dd>
								</Fragment>
							))}
					</dl>
				</article>
			))}
		</div>
	);
}

type ValueViewProps = {
	value: JsonValue | undefined;
	level: number;
	path: Path;
	idPrefix: string;
	numberPrefix?: string;
	/** Inside a record: no subsection headings with anchors. */
	compact?: boolean;
};

function ValueView({ value, level, path, idPrefix, numberPrefix, compact }: ValueViewProps) {
	if (value === undefined || isPrimitive(value)) {
		const text = toText((value ?? "") as JsonPrimitive);
		if (!text) return <p className="text-sm italic text-muted-foreground">Not specified.</p>;
		return (
			<p className="text-[15px] leading-7">
				<RichText text={text} />
			</p>
		);
	}

	if (Array.isArray(value)) {
		const shape = classifyArray(value);
		if (shape.kind === "list") return <BulletList items={value} />;
		if (shape.kind === "table") return <DataTableView rows={value as JsonObject[]} columns={shape.columns} />;
		if (shape.kind === "records") return <RecordList rows={value as JsonObject[]} fields={shape.fields} />;
		return (
			<div className="flex flex-col gap-3">
				{value.map((item, i) => (
					<ValueView key={i} value={item} level={level} path={[...path, i]} idPrefix={idPrefix} compact={compact} />
				))}
			</div>
		);
	}

	if (isKeyValueObject(value)) return <KeyValueGrid value={value} />;

	return (
		<div className="flex flex-col gap-5">
			{Object.entries(value).map(([key, child], i) => {
				const number = numberPrefix ? `${numberPrefix}.${i + 1}` : undefined;
				const Heading = (level <= 3 ? "h3" : "h4") as "h3" | "h4";
				return (
					<section
						key={key}
						id={compact ? undefined : sectionId(idPrefix, [...path, key])}
						className="scroll-mt-28"
					>
						<Heading
							className={cn(
								"mb-2 font-display font-semibold text-primary",
								level <= 3 ? "text-base" : "text-sm",
							)}
						>
							{number && <span className="mr-2 text-raise-gold">{number}</span>}
							{key}
						</Heading>
						<ValueView value={child} level={level + 1} path={[...path, key]} idPrefix={idPrefix} compact={compact} />
					</section>
				);
			})}
		</div>
	);
}

type DocumentContentViewProps = {
	content: DocContent;
	/** Prefix for section anchors (outline navigation). */
	idPrefix: string;
};

/** The whole document, in stored order, numbered like the Word export. */
export function DocumentContentView({ content, idPrefix }: DocumentContentViewProps) {
	const numbers = numberSections(content);
	const control = content[DOCUMENT_CONTROL_KEY];

	return (
		<div className="flex flex-col gap-10">
			{isPlainObject(control) && (
				<section id={sectionId(idPrefix, [DOCUMENT_CONTROL_KEY])} className="scroll-mt-28">
					<h2 className="mb-3 text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground">
						{DOCUMENT_CONTROL_KEY}
					</h2>
					<ValueView value={control} level={3} path={[DOCUMENT_CONTROL_KEY]} idPrefix={idPrefix} />
				</section>
			)}
			{Object.entries(content)
				.filter(([key]) => key !== DOCUMENT_CONTROL_KEY)
				.map(([key, value]) => (
					<section key={key} id={sectionId(idPrefix, [key])} className="scroll-mt-28">
						<h2 className="mb-4 flex items-baseline gap-3 border-b border-raise-border/70 pb-2 text-xl font-semibold text-foreground">
							<span className="font-display text-raise-gold">{numbers[key]}.</span>
							{key}
						</h2>
						<ValueView value={value} level={3} path={[key]} idPrefix={idPrefix} numberPrefix={numbers[key]} />
					</section>
				))}
		</div>
	);
}

export default DocumentContentView;
