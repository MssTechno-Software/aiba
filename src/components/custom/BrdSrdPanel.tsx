import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import {
	BotIcon,
	CheckCircle2,
	Download,
	FileText,
	Loader2,
	SendHorizonal,
	UserIcon,
} from "lucide-react";

import { Button } from "~/components/ui/button";
import { VoiceInput } from "~/components/ui/voice-input";
import { InlineError } from "~/components/custom/InlineError";
import { useToast } from "~/hooks/use-toast";
import { cn } from "~/lib/utils";
import {
	downloadDocument,
	getErrorMessage,
	requirementsServices,
	type BrdSrdLinks,
	type RequirementsIntakeResponse,
} from "~/services";

type DocKind = "brd" | "srd";

const DOCS: Record<DocKind, { short: string; title: string; description: string }> = {
	brd: {
		short: "BRD",
		title: "Business Requirements Document",
		description: "Business objectives, stakeholders, business requirements and rules, scope, risks and success metrics.",
	},
	srd: {
		short: "SRD",
		title: "Software Requirements Document",
		description: "Functional and non-functional requirements, data requirements, system interfaces and dependencies.",
	},
};

type ThreadItem =
	| { kind: "user"; text: string; saved?: boolean }
	| { kind: "reply"; response: RequirementsIntakeResponse };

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

function Reply({ response }: { response: RequirementsIntakeResponse }) {
	if (response.status === "documents_generated") {
		return (
			<Bubble isMe={false}>
				<div className="flex flex-col gap-2">
					<p className="flex items-center gap-2 font-semibold text-primary">
						<CheckCircle2 className="size-4 shrink-0 text-raise-gold" />
						Requirements complete. BRD and SRD generated.
					</p>
					{response.summaryOfUnderstanding && <Summary text={response.summaryOfUnderstanding} />}
				</div>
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
				{response.nextAction && <p className="text-xs leading-5 text-muted-foreground">{response.nextAction}</p>}
			</div>
		</Bubble>
	);
}

type LinksState = {
	/** null: no BRD/SRD generated yet. */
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
	/** Shared project-level BRD/SRD links (GET /documentation/BRD-SRD). */
	links: LinksState;
};

export function BrdSrdPanel({ projectId, savedMessages, links }: BrdSrdPanelProps) {
	const { toast } = useToast();
	const [thread, setThread] = useState<ThreadItem[]>([]);
	const [text, setText] = useState("");
	// Mirror of the input for code that runs after an await.
	const textRef = useRef("");
	textRef.current = text;
	const [downloading, setDownloading] = useState<DocKind | null>(null);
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

	const hasLinks = !!links.data?.brdDownloadLink && !!links.data?.srdDownloadLink;
	const isComplete =
		hasLinks || thread.some((item) => item.kind === "reply" && item.response.status === "documents_generated");

	const handleSend = async (e?: FormEvent) => {
		e?.preventDefault();
		const message = text.trim();
		if (!message || sendingRef.current) return;

		sendingRef.current = true;
		reset();
		setThread((current) => [...current, { kind: "user", text: message }]);
		try {
			const response = await sendIntake({ projectId, message });
			// Keep anything dictated while the message was sending; voice carries
			// on recording (it only stops when the user turns it off).
			const current = textRef.current.trim();
			const rest = current.startsWith(message) ? current.slice(message.length).trim() : "";
			setText(rest);
			voicePrefixRef.current = rest ? `${rest} ` : "";
			setVoiceResetKey((key) => key + 1);
			// When the documents were generated, the intake mutation fetches their links once.
			setThread((current) => [...current, { kind: "reply", response }]);
		} catch {
			// Keep what the user typed; the message bubble is removed so they can resend.
			setThread((current) => current.slice(0, -1));
		} finally {
			sendingRef.current = false;
		}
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

	const handleDownload = async (kind: DocKind) => {
		const link = kind === "brd" ? links.data?.brdDownloadLink : links.data?.srdDownloadLink;
		if (!link || downloading) return;
		setDownloading(kind);
		try {
			await downloadDocument(link);
			toast({
				title: `${DOCS[kind].short} is downloading`,
				description: `The ${DOCS[kind].title} for this project is being saved.`,
			});
		} catch (downloadError) {
			toast({
				title: `Couldn't download the ${DOCS[kind].short}`,
				description: getErrorMessage(downloadError),
				variant: "destructive",
			});
		} finally {
			setDownloading(null);
		}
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
							enough to write the BRD and SRD.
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
							) : (
								<Reply key={index} response={item.response} />
							),
						)}
						{isPending && (
							<p
								role="status"
								className="mx-auto flex items-center gap-2 rounded-full border border-raise-border/70 bg-card px-3 py-1.5 text-xs text-muted-foreground shadow-sm"
							>
								<Loader2 className="size-3.5 shrink-0 animate-spin text-raise-gold" />
								Analysing your requirements. Generating documents can take up to a minute.
							</p>
						)}
					</div>
				</div>

				<div className="flex flex-col gap-3 border-t bg-card p-3 sm:p-4">
					{error && (
						<InlineError
							title="Your requirements weren't sent"
							error={error}
							action={
								<Button size="sm" variant="outline" onClick={() => handleSend()} disabled={isPending || !text.trim()}>
									Try again
								</Button>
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
							disabled={isPending}
							placeholder={
								isRecording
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
							disabled={isPending || !text.trim()}
							aria-busy={isPending}
							aria-label={isPending ? "Sending" : "Send"}
							className="shrink-0 px-3 active:scale-[0.97]"
						>
							{isPending ? <Loader2 className="size-4 animate-spin" /> : <SendHorizonal className="size-4" />}
							<span className="hidden sm:inline">{isPending ? "Sending..." : "Send"}</span>
						</Button>
					</form>
				</div>
			</section>

			{/* B. Generated documents */}
			<section aria-labelledby="documents-heading" className="flex flex-col gap-4">
				<div className="flex flex-col gap-0.5">
					<h3 id="documents-heading" className="font-display font-semibold text-primary">
						Generated documents
					</h3>
					<p className="text-sm text-muted-foreground">
						Both documents are built together from the same requirements.
					</p>
				</div>

				{(links.isPending || links.isFetching) && !hasLinks ? (
					<p role="status" className="flex items-center gap-2 rounded-xl border border-dashed bg-raise-surface/30 p-5 text-sm text-muted-foreground">
						<Loader2 className="size-4 animate-spin text-raise-gold" />
						{links.isPending && !links.isFetching
							? "Checking for generated documents…"
							: "Preparing the BRD and SRD documents…"}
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
							Complete the requirements intake above. RAISE generates the BRD and SRD as soon as it
							has enough information.
						</p>
					</div>
				) : null}

				<div className="grid gap-4 sm:grid-cols-2">
					{(["brd", "srd"] as const).map((kind) => (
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
							<Button
								className="self-start"
								onClick={() => handleDownload(kind)}
								disabled={!hasLinks || downloading === kind}
								aria-busy={downloading === kind}
							>
								{downloading === kind ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
								{downloading === kind ? "Downloading..." : `Download ${DOCS[kind].short}`}
							</Button>
						</div>
					))}
				</div>
			</section>
		</div>
	);
}

export default BrdSrdPanel;
