import { useMemo } from "react";
import { useNavigate } from "react-router";
import {
	Calculator,
	CheckCircle2,
	CircleDot,
	Download,
	FileText,
	Loader2,
	MessageSquareText,
	PencilLine,
	RefreshCw,
} from "lucide-react";

import { Button } from "~/components/ui/button";
import { Skeleton } from "~/components/ui/skeleton";
import { InlineError } from "~/components/custom/InlineError";
import { DocumentContentView } from "./DocumentContentView";
import { DocumentOutline } from "./DocumentOutline";
import { useDocumentDownload } from "./useDocumentDownload";
import { WordPreview } from "./word/WordPreview";
import { buildOutline } from "~/lib/document-content";
import { DOCUMENT_TYPES, type DocKey } from "~/lib/document-types";
import { useHasDraft } from "~/lib/document-drafts";
import { formatDate } from "~/lib/dates";
import { cn } from "~/lib/utils";
import { documentsServices, projectsServices } from "~/services";

type DocumentPanelProps = {
	projectId: string;
	projectName?: string;
	docKey: DocKey;
	/** Load the document only once its tab has been opened. */
	active: boolean;
	/** Opens the requirements intake, where BRD and SRS are generated. */
	onGoToIntake: () => void;
};

export const editorPath = (projectId: string, docKey: DocKey) =>
	`/project/${projectId}/documents/${docKey}/edit`;

export function DocumentPanel({ projectId, projectName, docKey, active, onGoToIntake }: DocumentPanelProps) {
	const info = DOCUMENT_TYPES[docKey];

	if (!info.backendType) return <EstimationUnavailable />;

	return (
		<GeneratedDocumentPanel
			projectId={projectId}
			projectName={projectName}
			docKey={docKey}
			active={active}
			onGoToIntake={onGoToIntake}
		/>
	);
}

function GeneratedDocumentPanel({ projectId, projectName, docKey, active, onGoToIntake }: DocumentPanelProps) {
	const navigate = useNavigate();
	const info = DOCUMENT_TYPES[docKey];
	const hasDraft = useHasDraft(projectId, docKey);
	const { download, downloading } = useDocumentDownload(projectId);
	const { data: project } = projectsServices.useGetProjectById(projectId);

	const { data: document, isPending, isFetching, error, refetch } = documentsServices.useEditableDocument(
		projectId,
		docKey,
		active,
	);

	const idPrefix = `view-${docKey}`;
	const outline = useMemo(
		() => (document ? buildOutline(document.content, idPrefix) : []),
		[document, idPrefix],
	);

	if (error && !document) {
		return (
			<InlineError
				title={`Couldn't load the ${info.short}`}
				error={error}
				action={
					<Button size="sm" variant="outline" onClick={() => refetch()} disabled={isFetching}>
						{isFetching ? <Loader2 className="animate-spin" /> : <RefreshCw />}
						Retry
					</Button>
				}
			/>
		);
	}

	if (isPending) return <DocumentSkeleton />;

	if (document === null) {
		return (
			<EmptyState
				icon={<FileText className="size-6" />}
				title={`No ${info.short} yet`}
				description={`The ${info.title} is generated together with the ${
					docKey === "brd" ? "SRS" : "BRD"
				} from the requirements intake. Describe the project there and RAISE will write both documents once it has enough information.`}
				action={
					<Button onClick={onGoToIntake}>
						<MessageSquareText />
						Go to requirements intake
					</Button>
				}
			/>
		);
	}

	return (
		<div className="flex flex-col gap-6">
			{/* Document header */}
			<div className="flex flex-col gap-4 rounded-xl border bg-card p-4 shadow-soft sm:flex-row sm:items-center sm:justify-between sm:p-5">
				<div className="flex min-w-0 items-start gap-3">
					<span className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-raise-surface text-raise-gold">
						<FileText className="size-5" />
					</span>
					<div className="min-w-0">
						<h3 className="truncate text-lg font-semibold text-foreground" title={document.documentTitle}>
							{document.documentTitle}
						</h3>
						<div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
							<span className="rounded-full border border-raise-border bg-raise-ivory px-2 py-0.5 font-semibold text-primary">
								{info.short}
							</span>
							{projectName && <span className="truncate">{projectName}</span>}
							<span aria-hidden>·</span>
							<span>Last updated {formatDate(document.lastModified, "not recorded")}</span>
							<span aria-hidden>·</span>
							<SaveStatus hasDraft={hasDraft} refreshing={isFetching} />
						</div>
					</div>
				</div>
				<div className="flex shrink-0 gap-2">
					<Button
						variant="outline"
						onClick={() => download(docKey)}
						disabled={!!downloading}
						aria-busy={downloading === docKey}
					>
						{downloading === docKey ? <Loader2 className="animate-spin" /> : <Download />}
						{downloading === docKey ? "Preparing…" : "Download"}
					</Button>
					<Button onClick={() => navigate(editorPath(projectId, docKey))}>
						<PencilLine />
						{hasDraft ? "Continue editing" : "Edit"}
					</Button>
				</div>
			</div>

			{/* The Word file, page by page, as in the editor. The plain view is the fallback. */}
			<WordPreview
				projectId={projectId}
				project={project}
				docKey={docKey}
				document={document}
				fallback={
					<div className="grid gap-6 xl:grid-cols-[14rem_minmax(0,1fr)]">
						<aside className="hidden xl:block">
							<DocumentOutline items={outline} className="sticky top-6 max-h-[calc(100vh-3rem)] overflow-y-auto raise-scroll" />
						</aside>
						<article
							aria-label={document.documentTitle}
							className="min-w-0 rounded-xl border border-raise-border/80 bg-card px-5 py-8 shadow-soft sm:px-10 sm:py-10"
						>
							<header className="mb-10 border-b border-raise-border/70 pb-6">
								<p className="text-xs font-semibold uppercase tracking-[0.2em] text-raise-gold">{info.title}</p>
								<h1 className="mt-2 text-2xl font-semibold leading-tight sm:text-3xl">{document.documentTitle}</h1>
							</header>
							<DocumentContentView content={document.content} idPrefix={idPrefix} />
						</article>
					</div>
				}
			/>
		</div>
	);
}

function SaveStatus({ hasDraft, refreshing }: { hasDraft: boolean; refreshing: boolean }) {
	if (hasDraft) {
		return (
			<span className="inline-flex items-center gap-1 font-medium text-raise-gold">
				<CircleDot className="size-3.5" />
				Unsaved changes in the editor
			</span>
		);
	}
	if (refreshing) {
		return (
			<span className="inline-flex items-center gap-1">
				<Loader2 className="size-3.5 animate-spin" />
				Checking for updates
			</span>
		);
	}
	return (
		<span className="inline-flex items-center gap-1 font-medium text-primary">
			<CheckCircle2 className="size-3.5 text-raise-gold" />
			Saved
		</span>
	);
}

function EmptyState({
	icon,
	title,
	description,
	action,
	className,
}: {
	icon: React.ReactNode;
	title: string;
	description: string;
	action?: React.ReactNode;
	className?: string;
}) {
	return (
		<div
			className={cn(
				"flex flex-col items-center gap-3 rounded-xl border border-dashed bg-raise-surface/30 px-6 py-12 text-center",
				className,
			)}
		>
			<span className="flex size-12 items-center justify-center rounded-full bg-card text-raise-gold ring-1 ring-raise-border">
				{icon}
			</span>
			<p className="font-display text-lg font-semibold">{title}</p>
			<p className="max-w-lg text-sm leading-6 text-muted-foreground">{description}</p>
			{action && <div className="mt-2">{action}</div>}
		</div>
	);
}

/** The RAISE server has no estimation generation or edit endpoints yet. */
function EstimationUnavailable() {
	const info = DOCUMENT_TYPES.estimation;
	return (
		<EmptyState
			icon={<Calculator className="size-6" />}
			title="Estimation isn't available yet"
			description={`The ${info.title} can't be generated for this project yet, because estimation is not enabled on the RAISE server. Once it is, estimates will be generated, edited, saved and downloaded here, just like the BRD and SRS.`}
			action={
				<Button disabled title="Estimation isn't enabled on the RAISE server yet">
					<Calculator />
					Generate estimation
				</Button>
			}
		/>
	);
}

function DocumentSkeleton() {
	return (
		<div className="flex flex-col gap-6" role="status" aria-label="Loading document">
			<div className="flex items-center gap-3 rounded-xl border bg-card p-5 shadow-soft">
				<Skeleton className="size-11 rounded-lg" />
				<div className="flex flex-1 flex-col gap-2">
					<Skeleton className="h-5 w-2/5" />
					<Skeleton className="h-3 w-3/5" />
				</div>
				<Skeleton className="h-10 w-24" />
				<Skeleton className="h-10 w-20" />
			</div>
			<div className="rounded-xl border bg-card px-10 py-10 shadow-soft">
				<Skeleton className="h-3 w-40" />
				<Skeleton className="mt-3 h-8 w-3/5" />
				<div className="mt-10 flex flex-col gap-3">
					{[0, 1, 2].map((i) => (
						<div key={i} className="flex flex-col gap-2 pb-6">
							<Skeleton className="h-5 w-1/3" />
							<Skeleton className="h-3 w-full" />
							<Skeleton className="h-3 w-11/12" />
							<Skeleton className="h-3 w-4/5" />
						</div>
					))}
				</div>
			</div>
		</div>
	);
}

export default DocumentPanel;
