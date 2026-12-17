import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import {
	AlertCircle,
	ArrowLeft,
	Bold,
	CheckCircle2,
	CircleDot,
	Download,
	Info,
	Loader2,
	Redo2,
	RotateCcw,
	Save,
	Undo2,
} from "lucide-react";

import { Button } from "~/components/ui/button";
import { Skeleton } from "~/components/ui/skeleton";
import { InlineError } from "~/components/custom/InlineError";
import { DocumentOutline, scrollToSection } from "~/components/documents/DocumentOutline";
import { useDocumentDownload } from "~/components/documents/useDocumentDownload";
import { useDocumentHistory } from "~/components/documents/editor/useDocumentHistory";
import { WordDocument, type WordEditorState } from "~/components/documents/word/WordDocument";
import {
	PROJECT_FIELDS,
	projectFieldsOf,
	sectionDomId,
	sectionIdMap,
	toggleSelectionBold,
} from "~/components/documents/word/wordHelpers";
import { useWordFile } from "~/components/documents/word/useWordFile";
import { useToast } from "~/hooks/use-toast";
import { contentEquals, validateContent, type OutlineItem } from "~/lib/document-content";
import { documentDrafts } from "~/lib/document-drafts";
import { DOCUMENT_TYPES, isDocKey, type DocKey } from "~/lib/document-types";
import { numberHeadings, orderContent, type BoundDocument, type ProjectField, type ProjectFields } from "~/lib/docx/bind";
import { formatDate } from "~/lib/dates";
import { cn } from "~/lib/utils";
import {
	brdSrdLinksKey,
	documentsServices,
	getErrorMessage,
	projectsServices,
	type EditableDocument,
	type ProjectType,
} from "~/services";

const projectPath = (projectId: string, docKey?: DocKey) =>
	`/project/${projectId}${docKey ? `?tab=${docKey}` : ""}`;

const PROJECT_FIELD_LABELS: Record<ProjectField, string> = {
	projectName: "Project name",
	clientName: "Client",
	projectManager: "Project manager",
	productOwner: "Product owner",
	businessAnalysts: "Business analysts",
};

const sameProject = (a: ProjectFields, b: ProjectFields) => PROJECT_FIELDS.every((f) => (a[f] ?? "") === (b[f] ?? ""));

/**
 * Dedicated editor for a generated document (BRD or SRS).
 * Route: /project/:id/documents/:docType/edit
 *
 * Shows the generated Word file page by page and edits it in place. Edits
 * change the saved document content (GET / PUT /documentation/edit/...), and
 * cover-page details change the project (PUT /project/:id). Saving rebuilds
 * the Word file on the backend, and the editor then shows the rebuilt file.
 */
const DocumentEditorPage = () => {
	const { id, docType } = useParams<{ id: string; docType: string }>();
	const navigate = useNavigate();
	const docKey = isDocKey(docType) ? docType : null;
	const supported = !!docKey && !!DOCUMENT_TYPES[docKey].backendType;

	const projectQuery = projectsServices.useGetProjectById(id);
	const {
		data: document,
		isPending,
		error,
		refetch,
		isFetching,
	} = documentsServices.useEditableDocument(id, docKey ?? "brd", supported);

	if (!id || !docKey || !supported) {
		return (
			<EditorMessage
				title="This document can't be edited"
				description={
					docKey === "estimation"
						? "Estimation isn't available on the RAISE server yet, so there is nothing to edit."
						: "The link doesn't point to a BRD or SRS."
				}
				onBack={() => navigate(id ? projectPath(id) : "/")}
			/>
		);
	}

	if (error && !document) {
		return (
			<div className="mx-auto flex max-w-3xl flex-col gap-6">
				<BackLink onClick={() => navigate(projectPath(id, docKey))} />
				<InlineError
					title={`Couldn't load the ${DOCUMENT_TYPES[docKey].short} for editing`}
					error={error}
					action={
						<Button size="sm" variant="outline" onClick={() => refetch()} disabled={isFetching}>
							Retry
						</Button>
					}
				/>
			</div>
		);
	}

	// The cover page shows project details, so the project is loaded first.
	if (isPending || projectQuery.isPending) return <EditorSkeleton />;

	if (document === null) {
		return (
			<EditorMessage
				title={`No ${DOCUMENT_TYPES[docKey].short} to edit yet`}
				description="Generate the BRD and SRS from the project's requirements intake first."
				onBack={() => navigate(projectPath(id, docKey))}
			/>
		);
	}

	return (
		<WordEditorLoader
			// A fresh editor per document (and after switching documents).
			key={`${id}:${docKey}`}
			projectId={id}
			project={projectQuery.data}
			docKey={docKey}
			document={document}
		/>
	);
};

type LoaderProps = {
	projectId: string;
	project?: ProjectType;
	docKey: DocKey;
	document: EditableDocument;
};

type Session = {
	bound: BoundDocument;
	initial: WordEditorState;
	/** Last state the backend confirmed. */
	baseline: WordEditorState;
	restored: boolean;
	restoredStale: boolean;
	/** Increments after each save, which starts a fresh editor on the rebuilt Word file. */
	version: number;
};

/** Loads the Word file, then starts the editor on it. */
function WordEditorLoader({ projectId, project, docKey, document }: LoaderProps) {
	const navigate = useNavigate();
	const word = useWordFile(projectId, docKey);
	const [session, setSession] = useState<Session | null>(null);
	const started = useRef(false);

	const start = useCallback((refresh = false) => {
		const printed = projectFieldsOf(project);
		word
			.load({ content: document.content, project: printed, refresh })
			.then((bound) => {
				const content = orderContent(document.content, bound.order);
				const baseline: WordEditorState = { content, renames: {}, project: printed, added: [] };
				// Unsaved edits from earlier in this session, if any.
				const draft = documentDrafts.get(projectId, docKey);
				const stale = !!draft && draft.baseJson !== JSON.stringify(content) && draft.baseJson !== JSON.stringify(document.content);
				const initial: WordEditorState = draft
					? {
							content: draft.content,
							// Renamed headings refer to the Word file they were made in; drop them if the document changed since.
							renames: stale ? {} : draft.editor?.renames ?? {},
							project: draft.editor?.project ?? printed,
							added: stale ? [] : draft.editor?.added ?? [],
						}
					: baseline;
				setSession({ bound, initial, baseline, restored: !!draft, restoredStale: stale, version: 0 });
			})
			.catch(() => undefined);
	}, [docKey, document.content, project, projectId, word]);

	useEffect(() => {
		if (started.current) return;
		started.current = true;
		start();
	}, [start]);

	if (!session) {
		if (word.status === "error") {
			return (
				<div className="mx-auto flex max-w-3xl flex-col gap-6">
					<BackLink onClick={() => navigate(projectPath(projectId, docKey))} />
					<InlineError
						title={`Couldn't open the ${DOCUMENT_TYPES[docKey].short} Word file`}
						error={word.error}
						action={
							<Button size="sm" variant="outline" onClick={() => start(true)}>
								Retry
							</Button>
						}
					/>
				</div>
			);
		}
		return <EditorSkeleton label={`Opening the ${DOCUMENT_TYPES[docKey].short} Word file…`} />;
	}

	return (
		<DocumentEditor
			key={session.version}
			projectId={projectId}
			project={project}
			docKey={docKey}
			documentTitle={document.documentTitle}
			lastModified={document.lastModified}
			session={session}
			onSaved={async (saved, link) => {
				// Show the Word file the backend rebuilt from what was just saved.
				const bound = await word.load({ content: saved.content, project: saved.project, link });
				const state: WordEditorState = { content: saved.content, renames: {}, project: saved.project, added: [] };
				setSession((s) => ({
					bound,
					initial: state,
					baseline: state,
					restored: false,
					restoredStale: false,
					version: (s?.version ?? 0) + 1,
				}));
			}}
		/>
	);
}

type DocumentEditorProps = {
	projectId: string;
	project?: ProjectType;
	docKey: DocKey;
	documentTitle: string;
	lastModified: string | null;
	session: Session;
	onSaved: (saved: WordEditorState, downloadLink: string) => Promise<void>;
};

type SaveState = "idle" | "saving" | "saved" | "error";

function DocumentEditor({ projectId, project, docKey, documentTitle, lastModified, session, onSaved }: DocumentEditorProps) {
	const info = DOCUMENT_TYPES[docKey];
	const navigate = useNavigate();
	const { toast } = useToast();
	const queryClient = useQueryClient();
	const { download, downloading } = useDocumentDownload(projectId);
	const { mutateAsync: saveDocument } = documentsServices.useSaveDocument();
	const { mutateAsync: updateProject } = projectsServices.useUpdateProject();

	const { bound } = session;
	const [baseline, setBaseline] = useState<WordEditorState>(session.baseline);
	const { content: state, change, undo, redo, canUndo, canRedo } = useDocumentHistory<WordEditorState>(session.initial);
	const [showRestoredNotice, setShowRestoredNotice] = useState(session.restored);
	const [saveState, setSaveState] = useState<SaveState>(session.version > 0 ? "saved" : "idle");
	const [saveError, setSaveError] = useState<unknown>(null);
	const [validationError, setValidationError] = useState<string | null>(null);
	const [lastSavedAt, setLastSavedAt] = useState<string | null>(session.version > 0 ? new Date().toISOString() : lastModified);

	const contentDirty = useMemo(() => !contentEquals(state.content, baseline.content), [state.content, baseline.content]);
	const projectDirty = !sameProject(state.project, baseline.project);
	const isDirty = contentDirty || projectDirty;
	const isSaving = saveState === "saving";

	// Keep unsaved edits for this session (memory only), so leaving the editor
	// through the sidebar or Back does not lose them.
	useEffect(() => {
		if (isDirty) {
			documentDrafts.set(projectId, docKey, {
				content: state.content,
				editor: { renames: state.renames, project: state.project, added: state.added },
				baseJson: JSON.stringify(baseline.content),
				updatedAt: Date.now(),
			});
		} else {
			documentDrafts.clear(projectId, docKey);
		}
	}, [state, baseline, isDirty, projectId, docKey]);

	// The browser asks before a refresh or tab close would drop unsaved edits.
	useEffect(() => {
		if (!isDirty) return;
		const handler = (event: BeforeUnloadEvent) => {
			event.preventDefault();
			event.returnValue = "";
		};
		window.addEventListener("beforeunload", handler);
		return () => window.removeEventListener("beforeunload", handler);
	}, [isDirty]);

	const handleSave = useCallback(async () => {
		if (isSaving || !isDirty) return;
		// Finish the edit in progress (e.g. a heading that is being typed).
		(window.document.activeElement as HTMLElement | null)?.blur?.();

		let problem = validateContent(state.content);
		const emptyField = PROJECT_FIELDS.find((f) => (baseline.project[f] ?? "") !== "" && !(state.project[f] ?? "").trim());
		if (!problem && emptyField) {
			problem = `${PROJECT_FIELD_LABELS[emptyField]} can't be empty. Enter a value or undo the change.`;
		}
		setValidationError(problem);
		if (problem) return;

		setSaveState("saving");
		setSaveError(null);
		const submitted = state;
		try {
			// 1. Project details shown on the cover / sign-off pages.
			if (projectDirty && project) {
				const trimmed = Object.fromEntries(PROJECT_FIELDS.map((f) => [f, (submitted.project[f] ?? "").trim()])) as ProjectFields;
				await updateProject({ ...project, ...trimmed });
				setBaseline((b) => ({ ...b, project: submitted.project }));
				// Both Word files show the project details: the other document's file is out of date.
				queryClient.removeQueries({ queryKey: brdSrdLinksKey(projectId) });
			}
			// 2. The document; resolves after the backend stored it and rebuilt the Word file.
			const { downloadLink } = await saveDocument({ projectId, docKey, content: submitted.content });
			setBaseline(submitted);
			setSaveState("saved");
			setShowRestoredNotice(false);
			setLastSavedAt(new Date().toISOString());
			toast({
				title: `${info.short} saved`,
				description: "Your changes are saved and the Word document has been rebuilt.",
			});
			documentDrafts.clear(projectId, docKey);
			// 3. Show the rebuilt Word file.
			await onSaved(submitted, downloadLink).catch((error) => {
				toast({
					title: "Saved, but the updated Word file couldn't be shown",
					description: getErrorMessage(error),
					variant: "destructive",
				});
			});
		} catch (error) {
			// Edits stay in the editor (and in the session draft) for a retry.
			setSaveState("error");
			setSaveError(error);
			toast({
				title: `Couldn't save the ${info.short}`,
				description: getErrorMessage(error),
				variant: "destructive",
			});
		}
	}, [baseline.project, docKey, info.short, isDirty, isSaving, onSaved, project, projectDirty, projectId, queryClient, saveDocument, state, toast, updateProject]);

	const handleDiscard = () => {
		// Undoable: Undo brings the discarded edits back.
		change(() => baseline);
		setValidationError(null);
		setSaveError(null);
		setSaveState("idle");
		setShowRestoredNotice(false);
		toast({ title: "Changes discarded", description: "Use Undo to bring them back." });
	};

	const handleBold = () => {
		if (!toggleSelectionBold()) {
			toast({
				title: "Select some text first",
				description: "Select text in a paragraph, list item or table cell, then make it bold. Headings and labels can't be bold.",
			});
		}
	};

	// Keyboard shortcuts: Ctrl/Cmd+S save, Ctrl/Cmd+Z undo, Ctrl/Cmd+Shift+Z or Ctrl+Y redo.
	useEffect(() => {
		const onKeyDown = (e: KeyboardEvent) => {
			if (!(e.ctrlKey || e.metaKey)) return;
			const key = e.key.toLowerCase();
			if (key === "s") {
				e.preventDefault();
				void handleSave();
			} else if (key === "z" && !e.shiftKey) {
				e.preventDefault();
				undo();
			} else if ((key === "z" && e.shiftKey) || key === "y") {
				e.preventDefault();
				redo();
			}
		};
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, [handleSave, undo, redo]);

	// Outline: the section headings, numbered as in the document.
	const outline = useMemo<OutlineItem[]>(() => {
		const numbers = numberHeadings(bound, state.content, state.renames);
		const ids = sectionIdMap(bound, state.renames, state.added);
		return Object.keys(state.content).map((key) => ({
			id: sectionDomId(ids.get(key) ?? key),
			title: key,
			number: numbers.sections.get(key),
			children: [],
		}));
	}, [bound, state.content, state.renames, state.added]);

	const status = isSaving
		? { icon: <Loader2 className="size-3.5 animate-spin" />, text: "Saving…", tone: "text-muted-foreground" }
		: saveState === "error" && isDirty
			? { icon: <AlertCircle className="size-3.5" />, text: "Save failed", tone: "text-destructive" }
			: isDirty
				? { icon: <CircleDot className="size-3.5" />, text: "Unsaved changes", tone: "text-raise-gold" }
				: {
						icon: <CheckCircle2 className="size-3.5 text-raise-gold" />,
						text: saveState === "saved" ? "All changes saved" : "Saved",
						tone: "text-primary",
					};

	const title = state.project.projectName ? documentTitle.replace(session.baseline.project.projectName || "\u0000", state.project.projectName) : documentTitle;

	return (
		<div className="flex flex-col gap-6">
			{/* Top toolbar */}
			<div className="sticky top-0 z-20 -mx-4 -mt-8 border-b border-raise-border/80 bg-background/95 px-4 py-3 backdrop-blur supports-[backdrop-filter]:bg-background/80 sm:-mx-8 sm:px-8">
				<div className="flex flex-wrap items-center gap-x-4 gap-y-3">
					<div className="flex min-w-0 flex-1 items-center gap-3">
						<button
							type="button"
							onClick={() => navigate(projectPath(projectId, docKey))}
							aria-label={`Back to the ${info.short}`}
							title={isDirty ? "Back (your unsaved changes are kept for this session)" : "Back"}
							className="rounded-full bg-raise-surface p-1.5 text-primary ring-1 ring-raise-border transition-colors hover:bg-raise-champagne/40"
						>
							<ArrowLeft className="size-5" />
						</button>
						<div className="min-w-0">
							<div className="flex min-w-0 items-center gap-2">
								<span className="rounded-full border border-raise-border bg-raise-ivory px-2 py-0.5 text-[11px] font-semibold text-primary">
									{info.short}
								</span>
								<h1 className="truncate text-base font-semibold sm:text-lg" title={title}>
									{title}
								</h1>
							</div>
							<p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
								<span className={cn("inline-flex items-center gap-1 font-medium", status.tone)} role="status" aria-live="polite">
									{status.icon}
									{status.text}
								</span>
								{lastSavedAt && (
									<>
										<span aria-hidden>·</span>
										<span>Last saved {formatDate(lastSavedAt)}</span>
									</>
								)}
							</p>
						</div>
					</div>

					<div className="flex flex-wrap items-center gap-1.5">
						<div className="flex items-center rounded-md border border-input bg-card p-0.5" role="toolbar" aria-label="Editing">
							<ToolbarButton label="Undo (Ctrl+Z)" onClick={undo} disabled={!canUndo || isSaving}>
								<Undo2 />
							</ToolbarButton>
							<ToolbarButton label="Redo (Ctrl+Y)" onClick={redo} disabled={!canRedo || isSaving}>
								<Redo2 />
							</ToolbarButton>
							<span aria-hidden className="mx-0.5 h-5 w-px bg-border" />
							<ToolbarButton label="Bold (Ctrl+B)" onClick={handleBold} disabled={isSaving}>
								<Bold />
							</ToolbarButton>
						</div>
						{isDirty && (
							<Button variant="ghost" size="sm" onClick={handleDiscard} disabled={isSaving}>
								<RotateCcw />
								<span className="hidden md:inline">Discard</span>
							</Button>
						)}
						<Button
							variant="outline"
							size="sm"
							onClick={() => download(docKey)}
							disabled={isDirty || !!downloading || isSaving}
							title={isDirty ? "Save your changes to download them" : `Download the latest saved ${info.short}`}
						>
							{downloading === docKey ? <Loader2 className="animate-spin" /> : <Download />}
							<span className="hidden md:inline">Download</span>
						</Button>
						<Button size="sm" onClick={handleSave} disabled={!isDirty || isSaving} aria-busy={isSaving} className="min-w-[6.5rem]">
							{isSaving ? <Loader2 className="animate-spin" /> : <Save />}
							{isSaving ? "Saving…" : "Save"}
						</Button>
					</div>
				</div>
			</div>

			{/* Notices */}
			<div className="mx-auto flex w-full max-w-[51rem] flex-col gap-3 empty:hidden">
				{showRestoredNotice && (
					<div role="status" className="flex flex-wrap items-center gap-3 rounded-lg border border-raise-champagne/70 bg-raise-surface/50 px-4 py-3 text-sm">
						<CircleDot className="size-4 shrink-0 text-raise-gold" />
						<p className="min-w-0 flex-1 text-foreground">
							{session.restoredStale
								? "Your unsaved changes from earlier in this session were restored. The saved document has changed since then; saving will replace it with this version."
								: "Your unsaved changes from earlier in this session were restored."}
						</p>
						<Button size="sm" variant="ghost" onClick={() => setShowRestoredNotice(false)}>
							Dismiss
						</Button>
					</div>
				)}
				{projectDirty && (
					<div role="status" className="flex items-start gap-3 rounded-lg border border-raise-border bg-raise-ivory/70 px-4 py-3 text-sm">
						<Info className="mt-0.5 size-4 shrink-0 text-primary" />
						<p className="text-foreground">
							You changed project details shown on the cover page. Saving also updates the project, so the BRD and SRS both show the new
							details.
						</p>
					</div>
				)}
				{bound.unbound.length > 0 && (
					<div role="note" className="flex items-start gap-3 rounded-lg border border-raise-border bg-raise-ivory/70 px-4 py-3 text-sm">
						<Info className="mt-0.5 size-4 shrink-0 text-primary" />
						<p className="text-foreground">
							{bound.unbound.length === 1 ? "1 value" : `${bound.unbound.length} values`} in this document aren't shown in the Word file
							({bound.unbound.slice(0, 3).map((p) => p.join(" › ")).join("; ")}
							{bound.unbound.length > 3 ? "; …" : ""}). They are kept unchanged when you save.
						</p>
					</div>
				)}
				{validationError && <InlineError title="The document can't be saved yet" message={validationError} />}
				{saveState === "error" && saveError != null && isDirty && (
					<InlineError
						title={`Your ${info.short} wasn't saved`}
						error={saveError}
						action={
							<Button size="sm" variant="outline" onClick={handleSave}>
								Try again
							</Button>
						}
					/>
				)}
			</div>

			{/* Outline + pages */}
			<div className="grid gap-6 xl:grid-cols-[14rem_minmax(0,1fr)]">
				<aside className="hidden xl:block">
					<DocumentOutline items={outline} className="sticky top-28 max-h-[calc(100vh-8rem)] overflow-y-auto raise-scroll pr-1" />
				</aside>

				<div className="flex min-w-0 flex-col gap-3">
					{/* Small screens: jump to a section */}
					<label className="flex items-center gap-2 text-sm xl:hidden">
						<span className="shrink-0 text-muted-foreground">Jump to</span>
						<select
							className="h-9 min-w-0 flex-1 rounded-md border border-input bg-card px-2 text-sm"
							onChange={(e) => e.target.value && scrollToSection(e.target.value)}
							defaultValue=""
						>
							<option value="" disabled>
								Section…
							</option>
							{outline.map((item) => (
								<option key={item.id} value={item.id}>
									{item.number ? `${item.number}. ` : ""}
									{item.title}
								</option>
							))}
						</select>
					</label>

					<p className="text-center text-xs text-muted-foreground">
						Click any highlighted text to edit it in place. Enter adds a list item; Shift+Enter starts a new line. Hover a heading, list
						item or table row for more options.
					</p>
					<div className="overflow-x-auto rounded-xl bg-[#e8eaed] px-4 py-8 raise-scroll" aria-label={`Editing ${title}`}>
						<WordDocument
							bound={bound}
							state={state}
							printedProject={session.baseline.project}
							editable={!isSaving}
							onChange={change}
						/>
					</div>
				</div>
			</div>
		</div>
	);
}

function ToolbarButton({
	label,
	onClick,
	disabled,
	children,
}: {
	label: string;
	onClick: () => void;
	disabled?: boolean;
	children: React.ReactNode;
}) {
	return (
		<button
			type="button"
			aria-label={label}
			title={label}
			disabled={disabled}
			// Keep focus (and the text selection) in the document while clicking.
			onMouseDown={(e) => e.preventDefault()}
			onClick={onClick}
			className="flex size-8 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-raise-surface hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 disabled:pointer-events-none disabled:opacity-40 [&_svg]:size-4"
		>
			{children}
		</button>
	);
}

const BackLink = ({ onClick }: { onClick: () => void }) => (
	<button
		type="button"
		onClick={onClick}
		className="inline-flex items-center gap-2 self-start text-sm font-medium text-primary hover:text-raise-gold"
	>
		<ArrowLeft className="size-4" />
		Back to the project
	</button>
);

function EditorMessage({ title, description, onBack }: { title: string; description: string; onBack: () => void }) {
	return (
		<div className="mx-auto flex max-w-xl flex-col items-center gap-3 rounded-xl border border-dashed bg-raise-surface/30 px-6 py-14 text-center">
			<p className="font-display text-lg font-semibold">{title}</p>
			<p className="text-sm text-muted-foreground">{description}</p>
			<Button className="mt-2" onClick={onBack}>
				<ArrowLeft />
				Back to the project
			</Button>
		</div>
	);
}

function EditorSkeleton({ label = "Loading the editor" }: { label?: string }) {
	return (
		<div className="flex flex-col gap-6" role="status" aria-label={label}>
			<p className="flex items-center gap-2 text-sm text-muted-foreground">
				<Loader2 className="size-4 animate-spin" />
				{label}
			</p>
			<div className="flex items-center gap-3 border-b pb-4">
				<Skeleton className="size-8 rounded-full" />
				<div className="flex flex-1 flex-col gap-2">
					<Skeleton className="h-5 w-1/3" />
					<Skeleton className="h-3 w-1/4" />
				</div>
				<Skeleton className="h-9 w-28" />
				<Skeleton className="h-9 w-24" />
			</div>
			<div className="grid gap-8 lg:grid-cols-[15rem_minmax(0,1fr)]">
				<div className="hidden flex-col gap-2 lg:flex">
					{Array.from({ length: 8 }, (_, i) => (
						<Skeleton key={i} className="h-4 w-4/5" />
					))}
				</div>
				<div className="mx-auto w-full max-w-[52rem] rounded-xl border bg-card px-12 py-12">
					<Skeleton className="h-3 w-40" />
					<Skeleton className="mt-3 h-8 w-3/5" />
					{[0, 1, 2].map((i) => (
						<div key={i} className="mt-10 flex flex-col gap-2">
							<Skeleton className="h-5 w-1/3" />
							<Skeleton className="h-3 w-full" />
							<Skeleton className="h-3 w-11/12" />
						</div>
					))}
				</div>
			</div>
		</div>
	);
}

export default DocumentEditorPage;
