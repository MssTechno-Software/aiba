import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
	AlertTriangle,
	ArrowRight,
	BotIcon,
	CheckCircle2,
	Download,
	FileText,
	Loader2,
	RefreshCw,
	SendHorizonal,
	UserIcon,
} from "lucide-react";

import { Button } from "~/components/ui/button";
import { VoiceInput } from "~/components/ui/voice-input";
import { InlineError } from "~/components/custom/InlineError";
import { useToast } from "~/hooks/use-toast";
import { cn } from "~/lib/utils";
import { DOCUMENT_TYPES } from "~/lib/document-types";
import { useDocumentDownload } from "~/components/documents/useDocumentDownload";
import {
	brdSrdLinksKey,
	isInterruptedRequest,
	checkInterruptedIntake,
	getErrorMessage,
	isGenerationInProgress,
	requirementsServices,
	type BrdSrdLinks,
	documentQuality,
	type DocumentQuality,
	type IntakeMode,
	type RequirementsIntakeResponse,
} from "~/services";
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "~/components/ui/dialog";

/** The two documents the intake generates (the backend calls the SRS "SRC"). */
type DocKind = "brd" | "srs";
const DOCS = { brd: DOCUMENT_TYPES.brd, srs: DOCUMENT_TYPES.srs };

type ThreadItem =
	| { kind: "user"; text: string; saved?: boolean }
	| { kind: "reply"; response: RequirementsIntakeResponse }
	/** `canCheck`: offers "Check documents" (the reply was lost but RAISE may still finish). */
	| { kind: "notice"; tone: "success" | "warning"; text: string; canCheck?: boolean };

function Bubble({ isMe, children }: { isMe: boolean; children: React.ReactNode }) {
	return (
		<div className={cn("flex w-full items-start gap-2.5 sm:gap-3", isMe && "flex-row-reverse")}>
			<div
				aria-hidden
				className={cn(
					"mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full ring-1 sm:size-8",
					isMe
						? "bg-raise-surface text-primary ring-raise-border"
						: "bg-primary text-raise-champagne ring-raise-champagne/40",
				)}
			>
				{isMe ? <UserIcon className="size-4" /> : <BotIcon className="size-4" />}
			</div>
			<div
				className={cn(
					"min-w-0 max-w-[88%] rounded-2xl px-3.5 py-2.5 text-sm leading-6 [overflow-wrap:anywhere] sm:max-w-[78%] sm:px-4",
					isMe
						? "whitespace-pre-line rounded-tr-md bg-primary text-primary-foreground shadow-sm"
						: "rounded-tl-md border border-raise-border/80 bg-card text-foreground shadow-soft",
				)}
			>
				{children}
			</div>
		</div>
	);
}

const SectionLabel = ({ children }: { children: React.ReactNode }) => (
	<p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{children}</p>
);

// Long summaries start clamped to three lines so a reply stays compact.
function Summary({ text }: { text: string }) {
	const [expanded, setExpanded] = useState(false);
	const isLong = text.length > 220;
	return (
		<div className="rounded-lg bg-raise-surface/60 px-3 py-2">
			<SectionLabel>What I understood</SectionLabel>
			<p className={cn("mt-0.5 text-[13px] leading-5 text-muted-foreground", isLong && !expanded && "line-clamp-3")}>
				{text}
			</p>
			{isLong && (
				<button
					type="button"
					onClick={() => setExpanded((value) => !value)}
					aria-expanded={expanded}
					className="mt-1 text-xs font-medium text-primary underline-offset-2 transition-colors hover:text-raise-gold hover:underline"
				>
					{expanded ? "Show less" : "Show more"}
				</button>
			)}
		</div>
	);
}

/** One document's backend quality result: score, target, verdict and every remaining issue. */
function QualityResult({ label, quality }: { label: string; quality: DocumentQuality }) {
	const facts = [
		quality.score !== undefined ? `Score ${quality.score}` : null,
		quality.target !== undefined ? `target ${quality.target}` : null,
		quality.passed === undefined ? null : quality.passed ? "Passed" : "Not passed",
	].filter(Boolean);
	return (
		<div>
			<SectionLabel>{label} quality</SectionLabel>
			{facts.length > 0 && <p className="mt-0.5 text-[13px] leading-5">{facts.join(" · ")}</p>}
			{quality.remainingIssues.length > 0 && (
				<ol className="mt-1 list-decimal space-y-1 pl-5 text-[13px] leading-5 marker:font-semibold marker:text-raise-gold">
					{quality.remainingIssues.map((issue, i) => (
						<li key={i} className="pl-0.5">
							{issue}
						</li>
					))}
				</ol>
			)}
		</div>
	);
}

function Reply({
	response,
	action,
	showQuality = false,
}: {
	response: RequirementsIntakeResponse;
	action?: React.ReactNode;
	/** Only the latest generation shows its quality, so older results never look current. */
	showQuality?: boolean;
}) {
	if (response.status === "documents_generated") {
		const brdQuality = showQuality ? documentQuality(response, "BRD") : null;
		const srcQuality = showQuality ? documentQuality(response, "SRC") : null;
		return (
			<Bubble isMe={false}>
				<div className="flex flex-col gap-2">
					<p className="flex items-center gap-2 font-semibold text-primary">
						<CheckCircle2 className="size-4 shrink-0 text-raise-gold" />
						Requirements complete. BRD and SRS generated.
					</p>
					{response.summaryOfUnderstanding && <Summary text={response.summaryOfUnderstanding} />}
					{brdQuality && <QualityResult label={DOCS.brd.short} quality={brdQuality} />}
					{srcQuality && <QualityResult label={DOCS.srs.short} quality={srcQuality} />}
				</div>
			</Bubble>
		);
	}

	if (response.status === "documents_already_generated") {
		return (
			<Bubble isMe={false}>
				<p className="flex items-start gap-2">
					<CheckCircle2 className="mt-1 size-4 shrink-0 text-raise-gold" />
					<span>
						{response.message ||
							`Your ${DOCS.brd.short} and ${DOCS.srs.short} are already generated for this project. To change them, send your new or updated requirements.`}
					</span>
				</p>
			</Bubble>
		);
	}

	return (
		<Bubble isMe={false}>
			<div className="flex flex-col gap-2.5">
				{response.message && <p>{response.message}</p>}
				{response.summaryOfUnderstanding && <Summary text={response.summaryOfUnderstanding} />}
				{response.clarifyingQuestions.length > 0 && (
					<div>
						<SectionLabel>Please answer</SectionLabel>
						<ol className="mt-1 list-decimal space-y-1 pl-5 marker:font-semibold marker:text-raise-gold">
							{response.clarifyingQuestions.map((question) => (
								<li key={question} className="pl-0.5">
									{question}
								</li>
							))}
						</ol>
					</div>
				)}
				{/* next_action is an instruction for API clients (it names force_generate), not for people: not shown. */}
				{action}
			</div>
		</Bubble>
	);
}

function Notice({
	tone,
	text,
	action,
}: {
	tone: "success" | "warning";
	text: string;
	action?: React.ReactNode;
}) {
	return (
		<Bubble isMe={false}>
			<div className="flex flex-col gap-2">
				<p className="flex items-start gap-2">
					{tone === "success" ? (
						<CheckCircle2 className="mt-1 size-4 shrink-0 text-raise-gold" />
					) : (
						<AlertTriangle className="mt-1 size-4 shrink-0 text-raise-gold" />
					)}
					<span>{text}</span>
				</p>
				{action && <div className="pl-6">{action}</div>}
			</div>
		</Bubble>
	);
}

type LinksState = {
	/** null: no BRD/SRS generated yet. */
	data?: BrdSrdLinks | null;
	isPending: boolean;
	isFetching: boolean;
	error: unknown;
	refetch: () => unknown;
};

type BrdSrdPanelProps = {
	projectId: string;
	/** Requirement messages already saved for this project (from GET /conversation). */
	savedMessages: string[];
	/** Shared project-level BRD/SRS links (GET /documentation/BRD-SRC). */
	links: LinksState;
	/**
	 * True once the project and its saved conversation have loaded. Messages
	 * can be sent only then, so the first message always goes to a known
	 * project with its saved context in place.
	 */
	ready: boolean;
	/** Opens the BRD or SRS tab of this project. */
	onOpenDocument: (kind: DocKind) => void;
};

export function BrdSrdPanel({ projectId, savedMessages, links, ready, onOpenDocument }: BrdSrdPanelProps) {
	const { toast } = useToast();
	const queryClient = useQueryClient();
	const { download, downloading } = useDocumentDownload(projectId);
	// Set during the single check after an interrupted request.
	const [recovering, setRecovering] = useState(false);
	// Set while the user's "Check documents" request runs.
	const [checking, setChecking] = useState(false);
	const mountedRef = useRef(true);
	useEffect(
		() => () => {
			mountedRef.current = false;
		},
		[],
	);
	const [thread, setThread] = useState<ThreadItem[]>([]);
	const [text, setText] = useState("");
	// Mirror of the input for code that runs after an await.
	const textRef = useRef("");
	textRef.current = text;
	const [isRecording, setIsRecording] = useState(false);
	// Bumped after a message is sent so voice input starts a fresh transcript.
	const [voiceResetKey, setVoiceResetKey] = useState(0);
	// Text typed before the microphone was switched on; speech is appended to it.
	const voicePrefixRef = useRef("");
	// Synchronous guard against double submits (Enter + click, repeated clicks).
	const sendingRef = useRef(false);
	const scrollRef = useRef<HTMLDivElement>(null);
	// True while the user is at (or near) the newest message.
	const atBottomRef = useRef(true);
	const renderedCountRef = useRef(0);
	// Set while the app scrolls the conversation, so that animation is not
	// mistaken for the user scrolling away from the newest message.
	const autoScrollingRef = useRef(false);

	const { mutateAsync: sendIntake, isPending, error, reset } =
		requirementsServices.useRequirementsIntake();
	// The action of the request in flight (or of the last failed one, for "Try again").
	const [activeMode, setActiveMode] = useState<IntakeMode>("submit");
	const [confirmRegenerate, setConfirmRegenerate] = useState(false);

	// Restore requirement messages saved earlier. The server keeps only the
	// user's messages, not RAISE's clarifying questions.
	useEffect(() => {
		setThread((current) =>
			current.length ? current : savedMessages.map((message) => ({ kind: "user", text: message, saved: true })),
		);
	}, [savedMessages]);

	// Follow new messages inside the conversation only (never the page): always
	// after the user's own message, otherwise only if they are already at the
	// bottom, so reading earlier messages is not interrupted.
	useEffect(() => {
		const el = scrollRef.current;
		if (!el) return;
		const last = thread[thread.length - 1];
		const added = thread.length > renderedCountRef.current;
		const sentNow = added && last?.kind === "user" && !last.saved;
		const firstRender = renderedCountRef.current === 0;
		renderedCountRef.current = thread.length;
		if (firstRender || sentNow || atBottomRef.current) {
			autoScrollingRef.current = !firstRender;
			el.scrollTo({ top: el.scrollHeight, behavior: firstRender ? "auto" : "smooth" });
			atBottomRef.current = true;
		}
	}, [thread, isPending]);

	const handleConversationScroll = () => {
		const el = scrollRef.current;
		if (!el) return;
		const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
		if (autoScrollingRef.current) {
			if (atBottom) autoScrollingRef.current = false;
			return;
		}
		atBottomRef.current = atBottom;
	};
	// Any direct interaction hands scrolling back to the user.
	const releaseAutoScroll = () => {
		autoScrollingRef.current = false;
	};

	const hasLinks = !!links.data?.brdDownloadLink && !!links.data?.srcDownloadLink;
	const isComplete =
		hasLinks ||
		thread.some(
			(item) =>
				(item.kind === "reply" && item.response.status === "documents_generated") ||
				(item.kind === "notice" && item.tone === "success"),
		);
	const busy = isPending || recovering;
	const canSend = ready && !busy;
	// The latest requirements message of this conversation: what "Regenerate"
	// sends when nothing new is typed.
	const lastRequirement =
		[...thread].reverse().find((item): item is Extract<ThreadItem, { kind: "user" }> => item.kind === "user")?.text ?? "";
	const lastGeneratedIndex = thread.reduce(
		(found, item, i) => (item.kind === "reply" && item.response.status === "documents_generated" ? i : found),
		-1,
	);

	/** Clears the composer after a message the backend has accepted. */
	const clearSentText = (message: string) => {
		// Keep anything dictated while the message was sending; voice carries
		// on recording (it only stops when the user turns it off).
		const current = textRef.current.trim();
		const rest = current.startsWith(message) ? current.slice(message.length).trim() : "";
		setText(rest);
		voicePrefixRef.current = rest ? `${rest} ` : "";
		setVoiceResetKey((key) => key + 1);
	};

	/**
	 * The request failed with a gateway error or timeout (502/503/504, dropped
	 * connection), where the backend may still have received the message. Ask
	 * the backend once whether it did; nothing is polled. Without this check,
	 * "Try again" could send (and pay for) the same message twice. Later checks
	 * are manual only ("Check documents", a read-only GET).
	 */
	const recover = async (message: string, savedCountBefore: number, addedBubble: boolean) => {
		setRecovering(true);
		try {
			const result = await checkInterruptedIntake({
				projectId,
				message,
				savedCountBefore,
				hadDocumentsBefore: hasLinks,
			});
			if (!mountedRef.current) return;

			if (!result.messageSaved) {
				// Nothing reached the backend: show the error and keep the text to resend.
				if (addedBubble) setThread((current) => current.slice(0, -1));
				return;
			}

			reset();
			if (addedBubble) clearSentText(message);
			void queryClient.invalidateQueries({ queryKey: ["chat-history", String(projectId)] });
			if (addedBubble) {
				setThread((current) => [...current.slice(0, -1), { kind: "user", text: message, saved: true }]);
			}

			const documentsReady = result.documentsReady;
			setThread((current) => [
				...current,
				documentsReady
					? {
							kind: "notice",
							tone: "success",
							text: "The server returned an error before RAISE replied, but your requirements were saved and the BRD and SRS are ready.",
						}
					: {
							kind: "notice",
							tone: "warning",
							canCheck: true,
							text: "Your requirements were saved, but the server returned an error before RAISE replied. RAISE may still be generating the BRD and SRS, which can take a few minutes. Please don't send your message again: select Check documents in a few minutes to see whether they are ready.",
						},
			]);
			if (documentsReady) {
				void queryClient
					.fetchQuery({
						queryKey: brdSrdLinksKey(projectId),
						queryFn: () => requirementsServices.fetchBrdSrdLinks(projectId),
						staleTime: 0,
					})
					.catch(() => undefined);
				void queryClient.invalidateQueries({ queryKey: ["document", String(projectId)] });
			}
		} finally {
			if (mountedRef.current) setRecovering(false);
		}
	};

	/**
	 * "Check documents": asks the backend for the documents once, when the user
	 * chooses. Read-only (GET /documentation/BRD-SRC): it never starts AI generation.
	 */
	const checkAgain = async () => {
		if (checking) return;
		setChecking(true);
		try {
			const found = await queryClient.fetchQuery({
				queryKey: brdSrdLinksKey(projectId),
				queryFn: () => requirementsServices.fetchBrdSrdLinks(projectId),
				staleTime: 0,
			});
			if (!mountedRef.current) return;
			void queryClient.invalidateQueries({ queryKey: ["chat-history", String(projectId)] });
			if (found) {
				reset();
				void queryClient.invalidateQueries({ queryKey: ["document", String(projectId)] });
				setThread((current) => [
					...current.map((item) => (item.kind === "notice" ? { ...item, canCheck: false } : item)),
					{ kind: "notice", tone: "success", text: "The latest BRD and SRS are loaded from the server." },
				]);
			} else {
				toast({
					title: "Not ready yet",
					description: "RAISE hasn't finished the BRD and SRS yet. Select Check documents again in a few minutes.",
				});
			}
		} catch (checkError) {
			toast({
				title: "Couldn't check the documents",
				description: getErrorMessage(checkError),
				variant: "destructive",
			});
		} finally {
			if (mountedRef.current) setChecking(false);
		}
	};

	/**
	 * Sends one intake request. `mode` is the user's explicit action: a normal
	 * message ("submit") or "Regenerate". Without newly typed text,
	 * "regenerate" sends the latest requirements message.
	 */
	const send = async (mode: IntakeMode = "submit") => {
		const typed = text.trim();
		const message = typed || (mode === "submit" ? "" : lastRequirement.trim());
		if (!message || sendingRef.current || !ready || recovering) return;

		sendingRef.current = true;
		reset();
		setActiveMode(mode);
		// How often this exact message is already saved, to recognise it later.
		const savedCountBefore = savedMessages.filter((saved) => saved.trim() === message).length;
		// Only newly typed text becomes a new message bubble.
		const addedBubble = !!typed;
		if (addedBubble) setThread((current) => [...current, { kind: "user", text: message }]);
		try {
			const response = await sendIntake({ projectId, message, mode });
			if (addedBubble) clearSentText(message);
			// When the documents were generated, the intake mutation fetches their links once.
			setThread((current) => [...current, { kind: "reply", response }]);
		} catch (sendError) {
			if (isInterruptedRequest(sendError)) {
				await recover(message, savedCountBefore, addedBubble);
			} else if (addedBubble) {
				// Keep what the user typed; the message bubble is removed so they can resend.
				setThread((current) => current.slice(0, -1));
			}
		} finally {
			sendingRef.current = false;
		}
	};

	const handleSend = (e?: FormEvent) => {
		e?.preventDefault();
		void send("submit");
	};

	const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
		if (e.key === "Enter" && !e.shiftKey) {
			e.preventDefault();
			void handleSend();
		}
	};

	const handleVoiceStart = () => {
		voicePrefixRef.current = text.trim() ? `${text.trim()} ` : "";
		setIsRecording(true);
	};

	const handleTranscript = (transcript: string) => {
		setText(voicePrefixRef.current + transcript);
	};

	const handleVoiceError = (message: string) => {
		toast({ title: "Voice input unavailable", description: message, variant: "destructive" });
	};

	const savedCount = thread.filter((item) => item.kind === "user" && item.saved).length;

	return (
		<div className="flex w-full flex-col gap-8">
			{/* A. Requirements intake: header, scrolling conversation, composer */}
			<section
				aria-labelledby="intake-heading"
				className="flex min-w-0 flex-col overflow-hidden rounded-xl border bg-card shadow-soft"
			>
				<div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2 border-b bg-raise-surface/40 px-4 py-3 sm:px-5">
					<div className="flex min-w-0 flex-col gap-0.5">
						<h3 id="intake-heading" className="font-display font-semibold text-primary">
							Requirements intake
						</h3>
						<p className="text-xs leading-5 text-muted-foreground sm:text-sm">
							One conversation for both documents. RAISE asks clarifying questions until it has
							enough to write the BRD and SRS.
						</p>
					</div>
					{isComplete && (
						<span className="inline-flex items-center gap-1.5 rounded-full border border-raise-champagne/70 bg-raise-surface px-3 py-1 text-xs font-semibold text-primary">
							<CheckCircle2 className="size-3.5 text-raise-gold" />
							Requirements complete
						</span>
					)}
				</div>

				<div
					ref={scrollRef}
					onScroll={handleConversationScroll}
					onWheel={releaseAutoScroll}
					onTouchStart={releaseAutoScroll}
					onPointerDown={releaseAutoScroll}
					onKeyDown={releaseAutoScroll}
					role="log"
					aria-label="Requirements conversation"
					tabIndex={0}
					className="raise-scroll h-[clamp(16rem,52vh,30rem)] overflow-y-auto overflow-x-hidden overscroll-contain bg-raise-surface/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/40"
				>
					<div className="flex flex-col gap-3 p-3 sm:gap-4 sm:p-5">
						<Bubble isMe={false}>
							<p>
								Describe the project: the problem, users, main features, goals and constraints.
								I'll ask about anything that's missing.
							</p>
						</Bubble>
						{savedCount > 0 && (
							<p className="flex items-center gap-3 text-[11px] font-medium uppercase tracking-wider text-muted-foreground before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border">
								Saved earlier
							</p>
						)}
						{thread.map((item, index) =>
							item.kind === "user" ? (
								<Bubble key={index} isMe>
									{item.text}
								</Bubble>
							) : item.kind === "notice" ? (
								<Notice
									key={index}
									tone={item.tone}
									text={item.text}
									action={
										item.canCheck ? (
											<Button size="sm" variant="outline" onClick={checkAgain} disabled={checking} aria-busy={checking}>
												{checking && <Loader2 className="size-4 animate-spin" />}
												{checking ? "Checking..." : "Check documents"}
											</Button>
										) : undefined
									}
								/>
							) : (
								<Reply
									key={index}
									response={item.response}
									showQuality={index === lastGeneratedIndex}
								/>
							),
						)}
						{recovering && (
							<p
								role="status"
								className="mx-auto flex max-w-md items-center gap-2 rounded-2xl border border-raise-border/70 bg-card px-3 py-1.5 text-center text-xs text-muted-foreground shadow-sm"
							>
								<Loader2 className="size-3.5 shrink-0 animate-spin text-raise-gold" />
								The server returned an error. Checking whether your message was saved…
							</p>
						)}
						{isPending && (
							<p
								role="status"
								className="mx-auto flex items-center gap-2 rounded-full border border-raise-border/70 bg-card px-3 py-1.5 text-xs text-muted-foreground shadow-sm"
							>
								<Loader2 className="size-3.5 shrink-0 animate-spin text-raise-gold" />
								{activeMode === "regenerate"
									? "Regenerating the BRD and SRS. This can take a few minutes."
									: "Analysing your requirements. Generating documents can take up to a minute."}
							</p>
						)}
					</div>
				</div>

				<div className="flex flex-col gap-3 border-t bg-card p-3 sm:p-4">
					{!ready && (
						<p role="status" className="flex items-center gap-2 text-xs text-muted-foreground">
							<Loader2 className="size-3.5 animate-spin text-raise-gold" />
							Loading the project and its saved requirements…
						</p>
					)}
					{error && !recovering && (
						<InlineError
							title={isGenerationInProgress(error) ? "RAISE is still generating the documents" : "Your requirements weren't sent"}
							error={error}
							action={
								isGenerationInProgress(error) ? (
									// Resending is refused until the running generation finishes.
									<Button size="sm" variant="outline" onClick={checkAgain} disabled={checking} aria-busy={checking}>
										{checking && <Loader2 className="size-4 animate-spin" />}
										{checking ? "Checking..." : "Check documents"}
									</Button>
								) : (
									<Button
										size="sm"
										variant="outline"
										onClick={() => void send(activeMode)}
										disabled={!canSend || (activeMode === "submit" ? !text.trim() : !(text.trim() || lastRequirement))}
									>
										Try again
									</Button>
								)
							}
						/>
					)}

					{/* Same interaction as the app's text inputs: champagne border on hover,
					    gold border and soft gold ring while focused. */}
					<form
						onSubmit={handleSend}
						className={cn(
							"flex items-end gap-2 rounded-md border border-input bg-card p-2 transition-[border-color,box-shadow,background-color] duration-200",
							"hover:border-raise-champagne focus-within:border-raise-gold focus-within:ring-2 focus-within:ring-ring/30 focus-within:hover:border-raise-gold",
							isRecording && "border-raise-champagne bg-raise-surface/30",
						)}
					>
						<textarea
							aria-label="Your requirements"
							value={text}
							onChange={(e) => setText(e.target.value)}
							onKeyDown={handleKeyDown}
							rows={2}
							disabled={!canSend}
							placeholder={
								!ready
									? "Loading the project…"
									: isRecording
										? "Listening… speak your requirements"
										: "Type or speak your requirements, or answer the questions above..."
							}
							className="max-h-40 min-h-[2.75rem] min-w-0 flex-1 resize-y appearance-none bg-transparent px-2 py-1.5 text-base placeholder:text-muted-foreground focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 md:text-sm"
						/>
						<VoiceInput
							className="mb-0.5 shrink-0"
							onTranscript={handleTranscript}
							onStart={handleVoiceStart}
							onStop={() => setIsRecording(false)}
							onError={handleVoiceError}
							resetKey={voiceResetKey}
						/>
						<Button
							type="submit"
							size="sm"
							disabled={!canSend || !text.trim()}
							aria-busy={busy}
							aria-label={busy ? "Sending" : "Send"}
							className="shrink-0 px-3 active:scale-[0.97]"
						>
							{busy ? <Loader2 className="size-4 animate-spin" /> : <SendHorizonal className="size-4" />}
							<span className="hidden sm:inline">{busy ? "Sending..." : "Send"}</span>
						</Button>
					</form>
				</div>
			</section>

			{/* B. Generated documents */}
			<section aria-labelledby="documents-heading" className="flex flex-col gap-4">
				<div className="flex flex-wrap items-start justify-between gap-3">
				<div className="flex flex-col gap-0.5">
					<h3 id="documents-heading" className="font-display font-semibold text-primary">
						Generated documents
					</h3>
					<p className="text-sm text-muted-foreground">
						Both documents are built together from the same requirements. Open one to read, edit and
						save it.
					</p>
				</div>
					{hasLinks && (
						<Button
							variant="outline"
							size="sm"
							onClick={() => setConfirmRegenerate(true)}
							disabled={!canSend || !(text.trim() || lastRequirement)}
							aria-busy={busy && activeMode === "regenerate"}
						>
							{busy && activeMode === "regenerate" ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
							{busy && activeMode === "regenerate" ? "Regenerating..." : "Regenerate"}
						</Button>
					)}
				</div>

				<Dialog open={confirmRegenerate} onOpenChange={setConfirmRegenerate}>
					<DialogContent className="sm:max-w-[440px]">
						<DialogHeader>
							<DialogTitle className="font-display text-lg font-semibold">Regenerate the BRD and SRS?</DialogTitle>
							<DialogDescription>
								RAISE rebuilds both documents from the requirements in this conversation
								{text.trim() ? ", including the message you have typed" : ""}. Changes saved in the editor, and
								unsaved editor changes, are replaced.
							</DialogDescription>
							<p className="flex items-start gap-2 rounded-lg border border-raise-gold/40 bg-raise-gold/10 px-3 py-2 text-sm leading-5">
								<AlertTriangle className="mt-0.5 size-4 shrink-0 text-raise-gold" />
								<span>
									Regenerating uses AI again, so it adds to your usage cost. Select Regenerate only if you
									need new documents.
								</span>
							</p>
						</DialogHeader>
						<DialogFooter className="flex gap-2 items-stretch">
							<DialogClose asChild>
								<Button type="button" variant="outline" className="w-full">
									Cancel
								</Button>
							</DialogClose>
							<DialogClose asChild>
								<Button type="button" className="w-full" onClick={() => void send("regenerate")}>
									Regenerate
								</Button>
							</DialogClose>
						</DialogFooter>
					</DialogContent>
				</Dialog>

				{(links.isPending || links.isFetching) && !hasLinks ? (
					<p role="status" className="flex items-center gap-2 rounded-xl border border-dashed bg-raise-surface/30 p-5 text-sm text-muted-foreground">
						<Loader2 className="size-4 animate-spin text-raise-gold" />
						{links.isPending && !links.isFetching
							? "Checking for generated documents…"
							: "Preparing the BRD and SRS documents…"}
					</p>
				) : links.error ? (
					<InlineError
						title="Couldn't prepare the documents"
						error={links.error}
						action={
							<Button size="sm" variant="outline" onClick={() => links.refetch()}>
								Retry
							</Button>
						}
					/>
				) : !hasLinks ? (
					<div className="rounded-xl border border-dashed bg-raise-surface/30 p-6 text-center">
						<p className="font-display font-semibold">No documents yet</p>
						<p className="mt-1 text-sm text-muted-foreground">
							Complete the requirements intake above. RAISE generates the BRD and SRS as soon as it
							has enough information.
						</p>
					</div>
				) : null}

				<div className="grid gap-4 sm:grid-cols-2">
					{(["brd", "srs"] as const).map((kind) => (
						<div
							key={kind}
							className={cn(
								"flex flex-col gap-3 rounded-xl border bg-card p-5 shadow-soft transition-opacity",
								!hasLinks && "opacity-60",
							)}
						>
							<div className="flex items-start gap-3">
								<span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-raise-surface text-raise-gold">
									<FileText className="size-5" />
								</span>
								<div className="min-w-0">
									<p className="font-display font-semibold">
										{DOCS[kind].title} ({DOCS[kind].short})
									</p>
									<p className="mt-1 text-sm text-muted-foreground">{DOCS[kind].description}</p>
								</div>
							</div>
							<div className="flex flex-wrap gap-2">
								<Button onClick={() => onOpenDocument(kind)} disabled={!hasLinks}>
									Open {DOCS[kind].short}
									<ArrowRight className="size-4" />
								</Button>
								<Button
									variant="outline"
									onClick={() => download(kind)}
									disabled={!hasLinks || !!downloading}
									aria-busy={downloading === kind}
								>
									{downloading === kind ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
									{downloading === kind ? "Downloading..." : "Download"}
								</Button>
							</div>
						</div>
					))}
				</div>
			</section>
		</div>
	);
}

export default BrdSrdPanel;
