import { useEffect, useRef, useState } from "react";
import { Mic, MicOff } from "lucide-react";
import { Button } from "./button";
import { cn } from "~/lib/utils";

interface VoiceInputProps {
	/** Full transcript so far. `isFinal` is false while words are still being recognised. */
	onTranscript: (text: string, isFinal: boolean) => void;
	/** Called when the user turns recording on. */
	onStart?: () => void;
	/** Called when recording turns off (by the user, or because of an error). */
	onStop?: () => void;
	/** Receives a message that is ready to show to the user. */
	onError?: (message: string) => void;
	/** Turns recording off and prevents starting it (e.g. while a message is sending). */
	disabled?: boolean;
	/** Change this value to start a fresh transcript (e.g. after an answer is sent) while recording continues. */
	resetKey?: number;
	className?: string;
}

type SpeechWindow = Record<string, (new () => SpeechRecognition) | undefined>;
const speechWindow = window as unknown as SpeechWindow;
const SpeechRecognitionAPI =
	speechWindow.SpeechRecognition ||
	speechWindow.webkitSpeechRecognition ||
	speechWindow.mozSpeechRecognition ||
	speechWindow.msSpeechRecognition;

// Errors after which recording cannot continue → turn off and tell the user.
// Other errors (no-speech, network blips) are recovered by restarting the session.
const VOICE_ERROR_MESSAGES: Record<string, string> = {
	"not-allowed":
		"Microphone access is blocked. Allow microphone access for this site in your browser settings, then try again.",
	"service-not-allowed":
		"Voice input isn't allowed in this browser. You can type your answer instead.",
	"audio-capture":
		"No microphone was found. Connect a microphone and try again, or type your answer.",
	"language-not-supported":
		"Voice input isn't available for this language. Please type your answer.",
};

// Recoverable errors that keep failing in a row (e.g. offline) eventually stop recording.
const MAX_CONSECUTIVE_RESTART_FAILURES = 5;
const RECOVERABLE_FAILURE_MESSAGE =
	"Voice input keeps disconnecting. Check your internet connection and microphone, then turn the microphone on again.";

export const VOICE_UNSUPPORTED_MESSAGE =
	"Voice input isn't supported in this browser. Try Chrome or Edge, or type your answer.";

const joinText = (...parts: string[]) =>
	parts
		.map((p) => p.trim())
		.filter(Boolean)
		.join(" ");

/**
 * Microphone toggle with continuous speech-to-text.
 *
 * Recording stays on until the user turns it off: browsers end recognition
 * sessions on their own after silence or a time limit, so the session is
 * restarted transparently and the transcript is kept across restarts.
 */
export function VoiceInput({
	onTranscript,
	onStart,
	onStop,
	onError,
	disabled,
	resetKey,
	className,
}: VoiceInputProps) {
	const [isListening, setIsListening] = useState(false);

	const recognitionRef = useRef<SpeechRecognition | null>(null);
	// True while the user wants recording on. Only the user (or a fatal error) clears it.
	const wantListeningRef = useRef(false);
	// Text finalised in earlier sessions (and earlier results of this session).
	const committedRef = useRef("");
	const sessionFinalRef = useRef("");
	const interimRef = useRef("");
	// Results of the current session to ignore (already handled before a reset).
	const skipResultsRef = useRef(0);
	// How many results the current session has produced so far.
	const resultsSeenRef = useRef(0);
	const failuresRef = useRef(0);

	// Keep callbacks current without re-creating the recognition session.
	const callbacks = useRef({ onTranscript, onStart, onStop, onError });
	callbacks.current = { onTranscript, onStart, onStop, onError };

	const emit = (isFinal: boolean) =>
		callbacks.current.onTranscript(
			joinText(committedRef.current, sessionFinalRef.current, interimRef.current),
			isFinal,
		);

	const turnOff = (notify: boolean) => {
		wantListeningRef.current = false;
		const recognition = recognitionRef.current;
		recognitionRef.current = null;

		if (recognition) {
			recognition.onresult = null as never;
			recognition.onerror = null as never;
			recognition.onend = null as never;
			// abort() stops at once and releases the microphone.
			recognition.abort();
		}

		// Keep whatever was heard so far as the final text.
		committedRef.current = joinText(
			committedRef.current,
			sessionFinalRef.current,
			interimRef.current,
		);
		sessionFinalRef.current = "";
		interimRef.current = "";

		setIsListening(false);
		if (notify) {
			callbacks.current.onTranscript(committedRef.current, true);
			callbacks.current.onStop?.();
		}
	};

	const startSession = () => {
		const recognition: SpeechRecognition = new SpeechRecognitionAPI!();
		recognition.continuous = true;
		recognition.interimResults = true;
		recognition.lang = "en-US";
		recognitionRef.current = recognition;
		skipResultsRef.current = 0;
		resultsSeenRef.current = 0;
		sessionFinalRef.current = "";
		interimRef.current = "";

		recognition.onresult = (event: SpeechRecognitionEvent) => {
			failuresRef.current = 0;
			resultsSeenRef.current = event.results.length;
			let finalText = "";
			let interimText = "";

			for (let i = skipResultsRef.current; i < event.results.length; i++) {
				const result = event.results[i];
				if (result.isFinal) finalText += ` ${result[0].transcript}`;
				else interimText += ` ${result[0].transcript}`;
			}

			sessionFinalRef.current = finalText;
			interimRef.current = interimText;
			emit(!interimText.trim());
		};

		recognition.onerror = (event: SpeechRecognitionErrorEvent) => {
			if (event.error === "aborted" || event.error === "no-speech") {
				// Stopped on purpose, or a silence timeout: onend restarts if still on.
				return;
			}

			const fatalMessage = VOICE_ERROR_MESSAGES[event.error];
			console.error("[RAISE] Speech recognition error:", event.error);

			if (fatalMessage) {
				turnOff(true);
				callbacks.current.onError?.(fatalMessage);
				return;
			}

			failuresRef.current += 1;
		};

		recognition.onend = () => {
			if (recognitionRef.current !== recognition) return;

			// Carry this session's text over to the next session.
			committedRef.current = joinText(
				committedRef.current,
				sessionFinalRef.current,
				interimRef.current,
			);
			sessionFinalRef.current = "";
			interimRef.current = "";

			if (!wantListeningRef.current) return;

			if (failuresRef.current >= MAX_CONSECUTIVE_RESTART_FAILURES) {
				turnOff(true);
				callbacks.current.onError?.(RECOVERABLE_FAILURE_MESSAGE);
				return;
			}

			// The browser ended the session (silence or time limit): keep recording.
			try {
				startSession();
			} catch {
				turnOff(true);
				callbacks.current.onError?.(RECOVERABLE_FAILURE_MESSAGE);
			}
		};

		recognition.start();
	};

	const startListening = () => {
		if (!SpeechRecognitionAPI) {
			callbacks.current.onError?.(VOICE_UNSUPPORTED_MESSAGE);
			return;
		}

		wantListeningRef.current = true;
		failuresRef.current = 0;
		committedRef.current = "";

		try {
			startSession();
		} catch {
			turnOff(false);
			callbacks.current.onError?.(
				"Voice input couldn't start. Please try again, or type your answer.",
			);
			return;
		}

		setIsListening(true);
		callbacks.current.onStart?.();
		callbacks.current.onTranscript("", false);
	};

	// Start a fresh transcript (e.g. the answer was sent) without stopping
	// recording: forget earlier text and ignore results already recognised.
	useEffect(() => {
		committedRef.current = "";
		sessionFinalRef.current = "";
		interimRef.current = "";
		skipResultsRef.current = resultsSeenRef.current;
	}, [resetKey]);

	// Input disabled: stop recording.
	useEffect(() => {
		if (disabled && wantListeningRef.current) turnOff(true);
	}, [disabled]);

	// Leaving the page releases the microphone.
	useEffect(
		() => () => {
			if (wantListeningRef.current) turnOff(false);
		},
		[],
	);

	return (
		<Button
			type="button"
			variant="ghost"
			size="icon"
			disabled={disabled && !isListening}
			className={cn(
				"relative size-8 rounded-full transition-all duration-200",
				isListening
					? "bg-primary text-primary-foreground shadow-soft ring-2 ring-raise-champagne/60 hover:bg-raise-teal-secondary hover:text-primary-foreground"
					: "text-muted-foreground hover:bg-raise-surface hover:text-primary",
				className,
			)}
			onClick={isListening ? () => turnOff(true) : startListening}
			aria-pressed={isListening}
			aria-label={isListening ? "Stop voice input" : "Start voice input"}
			title={isListening ? "Stop voice input" : "Start voice input"}
			data-recording={isListening || undefined}
		>
			{isListening ? <Mic className="size-4" /> : <MicOff className="size-4" />}
			{isListening && (
				<span
					aria-hidden
					className="absolute -right-0.5 -top-0.5 flex size-2.5"
				>
					<span className="absolute inline-flex size-full rounded-full bg-raise-gold opacity-75 motion-safe:animate-ping" />
					<span className="relative inline-flex size-2.5 rounded-full bg-raise-gold ring-2 ring-card" />
				</span>
			)}
		</Button>
	);
}
