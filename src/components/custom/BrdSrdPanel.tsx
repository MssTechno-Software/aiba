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
import { ScrollArea } from "~/components/ui/scroll-area";
import { VoiceInput } from "~/components/ui/voice-input";
import { InlineError } from "~/components/custom/InlineError";
import { useToast } from "~/hooks/use-toast";
import { cn } from "~/lib/utils";
import {
	downloadDocument,
	getErrorMessage,
	getErrorStatus,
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
		<div className={cn("flex w-full gap-6", isMe && "flex-row-reverse justify-start")}>
			<div
				className={cn(
					"flex size-9 shrink-0 items-center justify-center rounded-full ring-1",
					isMe
						? "bg-raise-surface text-primary ring-raise-border"
						: "bg-primary text-raise-champagne ring-raise-champagne/40",
				)}
			>
				{isMe ? <UserIcon className="size-5" /> : <BotIcon className="size-5" />}
			</div>
			<div
				className={cn(
					"max-w-[80%] rounded-2xl px-4 py-3 text-sm leading-relaxed",
					isMe
						? "whitespace-pre-line rounded-tr-sm bg-primary text-primary-foreground"
						: "rounded-tl-sm border border-border bg-card text-foreground shadow-soft",
				)}
			>
				{children}
			</div>
		</div>
	);
}

function Reply({ response }: { response: RequirementsIntakeResponse }) {
	if (response.status === "documents_generated") {
		return (
			<Bubble isMe={false}>
				<div className="flex flex-col gap-2">
					<p className="flex items-center gap-2 font-semibold text-primary">
						<CheckCircle2 className="size-4 text-raise-gold" />
						Requirements complete. BRD and SRD generated.
					</p>
					{response.summaryOfUnderstanding && (
						<p className="text-muted-foreground">{response.summaryOfUnderstanding}</p>
					)}
				</div>
			</Bubble>
		);
	}

	return (
		<Bubble isMe={false}>
			<div className="flex flex-col gap-3">
				{response.message && <p>{response.message}</p>}
				{response.summaryOfUnderstanding && (
					<div>
						<p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
							What I understood
						</p>
						<p className="mt-1 text-muted-foreground">{response.summaryOfUnderstanding}</p>
					</div>
				)}
				{response.clarifyingQuestions.length > 0 && (
					<div>
						<p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
							Please answer
						</p>
						<ol className="mt-1.5 list-decimal space-y-1.5 pl-5 marker:font-semibold marker:text-raise-gold">
							{response.clarifyingQuestions.map((question) => (
								<li key={question}>{question}</li>
							))}
						</ol>
					</div>
				)}
				{response.nextAction && <p className="text-xs text-muted-foreground">{response.nextAction}</p>}
			</div>
		</Bubble>
	);
}

type LinksState = {
	data?: BrdSrdLinks;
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
	const bottomRef = useRef<HTMLDivElement>(null);

	const { mutateAsync: sendIntake, isPending, error, reset } =
		requirementsServices.useRequirementsIntake();

	// Restore requirement messages saved earlier. The server keeps only the
	// user's messages, not RAISE's clarifying questions.
	useEffect(() => {
		setThread((current) =>
			current.length ? current : savedMessages.map((message) => ({ kind: "user", text: message, saved: true })),
		);
	}, [savedMessages]);

	useEffect(() => {
		bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
	}, [thread.length, isPending]);

	const linksMissing = getErrorStatus(links.error) === 404;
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
			setThread((current) => [...current, { kind: "reply", response }]);
			// Requirements are sufficient: build the Word documents once and keep the links.
			if (response.status === "documents_generated") links.refetch();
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
			{/* A. Requirements intake */}
			<section aria-labelledby="intake-heading" className="flex flex-col gap-4">
				<div className="flex flex-wrap items-start justify-between gap-3">
					<div className="flex min-w-0 flex-col gap-0.5">
						<h3 id="intake-heading" className="font-display font-semibold text-primary">
							Requirements intake
						</h3>
						<p className="text-sm text-muted-foreground">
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

				<ScrollArea className="h-[24rem] w-full rounded-xl border bg-raise-surface/20">
					<div className="flex w-full flex-col gap-4 p-4 pe-5">
						<Bubble isMe={false}>
							<p>
								Describe the project: the problem, users, main features, goals and constraints.
								I'll ask about anything that's missing.
							</p>
						</Bubble>
						{savedCount > 0 && (
							<p className="text-center text-xs text-muted-foreground">
								Requirement messages saved earlier for this project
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
							<p role="status" className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
								<Loader2 className="size-4 animate-spin text-raise-gold" />
								Analysing your requirements. Generating documents can take up to a minute.
							</p>
						)}
						<div ref={bottomRef} className="h-0 w-full" />
					</div>
				</ScrollArea>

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

				<form
					onSubmit={handleSend}
					className={cn(
						"flex items-end gap-2 rounded-lg border border-input bg-card p-2 transition-colors focus-within:border-raise-gold",
						isRecording && "border-raise-champagne bg-raise-surface/30",
					)}
				>
					<VoiceInput
						className="mb-1"
						onTranscript={handleTranscript}
						onStart={handleVoiceStart}
						onStop={() => setIsRecording(false)}
						onError={handleVoiceError}
						resetKey={voiceResetKey}
					/>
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
						className="max-h-40 min-h-[2.75rem] flex-1 resize-y bg-transparent px-2 py-1.5 text-sm placeholder:text-muted-foreground focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
					/>
					<Button type="submit" disabled={isPending || !text.trim()} aria-busy={isPending} className="shrink-0">
						{isPending ? <Loader2 className="size-4 animate-spin" /> : <SendHorizonal className="size-4" />}
						{isPending ? "Sending..." : "Send"}
					</Button>
				</form>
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
				) : links.error && !linksMissing ? (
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
