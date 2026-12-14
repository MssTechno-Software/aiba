import { useState } from "react";
import { Mic, MicOff } from "lucide-react";
import { Button } from "./button";
import { cn } from "~/lib/utils";

interface VoiceInputProps {
	onTranscript: (text: string, isFinal: boolean) => void;
	onStart?: () => void;
	onStop?: () => void;
	onError?: (error: string) => void;
	className?: string;
}

const SpeechRecognitionAPI =
	(window as any).SpeechRecognition ||
	(window as any).webkitSpeechRecognition ||
	(window as any).mozSpeechRecognition ||
	(window as any).msSpeechRecognition;

export function VoiceInput({
	onTranscript,
	onStart,
	onStop,
	onError,
	className,
}: VoiceInputProps) {
	const [isListening, setIsListening] = useState(false);
	const [recognition, setRecognition] = useState<SpeechRecognition | null>(
		null,
	);

	const startListening = () => {
		if (!SpeechRecognitionAPI) {
			alert("Speech recognition is not supported in this browser.");
			return;
		}

		const recognition = new SpeechRecognitionAPI();
		recognition.continuous = true;
		recognition.interimResults = true;
		recognition.lang = "en-US";

		recognition.onresult = (event: SpeechRecognitionEvent) => {
			const result = event.results[event.results.length - 1];
			const transcript = result[0].transcript;

			if (result.isFinal) {
				onTranscript(transcript, true);
				recognition.stop();
				setIsListening(false);
			} else {
				onTranscript(transcript, false);
			}
		};

		recognition.onerror = (event: SpeechRecognitionErrorEvent) => {
			console.error("Speech recognition error:", event.error);
			onError?.(event.error);
			setIsListening(false);
		};

		recognition.onend = () => {
			setIsListening(false);
			onStop?.();
		};

		setRecognition(recognition);
		recognition.start();
		onStart?.();
		onTranscript("", false);
		setIsListening(true);
	};

	const stopListening = () => {
		if (recognition) {
			recognition.stop();
			setIsListening(false);
			onStop?.();
		}
	};

	return (
		<Button
			variant="ghost"
			size="icon"
			className={cn("h-fit w-fit", className)}
			onClick={isListening ? stopListening : startListening}
			title={isListening ? "Stop voice input" : "Start voice input"}
		>
			{!isListening ? (
				<MicOff className="h-4 w-4" />
			) : (
				<Mic className="h-4 w-4" />
			)}
		</Button>
	);
}
