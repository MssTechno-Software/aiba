import type { AxiosError, InternalAxiosRequestConfig } from "axios";

/**
 * RAISE error handling.
 *
 * Every failed API call becomes an ApiError with two separate parts:
 *  - `message`      — plain-language text that is safe to show to users.
 *  - `diagnostics`  — technical context (endpoint, status, backend response)
 *                     for developers. Logged to the console, never rendered.
 */

export type ApiErrorKind =
	| "network" // no response: offline, DNS, server down, CORS
	| "timeout" // no response within the request timeout
	| "http" // server responded with a non-2xx status
	| "invalid-response"; // 2xx, but not the JSON the app expects

export type ApiErrorDiagnostics = {
	method: string;
	endpoint: string;
	status?: number;
	code?: string;
	backendMessage?: string;
	responseBody?: string;
	durationMs?: number;
	timestamp: string;
};

export class ApiError extends Error {
	kind: ApiErrorKind;
	status?: number;
	/** Text the backend sent, if any. For diagnostics and mapping only. */
	backendMessage?: string;
	diagnostics: ApiErrorDiagnostics;

	constructor(
		message: string,
		kind: ApiErrorKind,
		diagnostics: ApiErrorDiagnostics,
	) {
		super(message);
		this.name = "ApiError";
		this.kind = kind;
		this.status = diagnostics.status;
		this.backendMessage = diagnostics.backendMessage;
		this.diagnostics = diagnostics;
	}
}

export const GENERIC_ERROR_MESSAGE =
	"Something went wrong. Please try again. If the problem continues, contact your administrator.";

const humanizeField = (field: string) =>
	field
		.replace(/_/g, " ")
		.replace(/([a-z])([A-Z])/g, "$1 $2")
		.replace(/\b\w/g, (c) => c.toUpperCase());

/**
 * Backend messages the app understands, mapped to user-facing text.
 * Only messages listed here are shown (rephrased); anything else falls back
 * to a status-based message so raw server text never reaches the UI.
 */
const KNOWN_BACKEND_MESSAGES: {
	pattern: RegExp;
	message: (match: RegExpMatchArray) => string;
}[] = [
	{
		pattern: /project not found/i,
		message: () =>
			"This project could not be found. It may have been deleted. Return to Requirements and choose another project.",
	},
	{
		// The backend calls the SRS "SRC" internally (formerly "SRD").
		pattern: /(brd|src|srd|srs) not found/i,
		message: () =>
			"The BRD and SRS haven't been generated for this project yet. Open the project's Requirements tab and complete the requirements intake first.",
	},
	{
		pattern: /analysis or document generation failed|failed to parse the stored document|create the word file/i,
		message: () =>
			"RAISE couldn't prepare the BRD and SRS this time. Please try again in a moment.",
	},
	{
		// 409 from POST /requirements-intake while an earlier request is still generating.
		pattern: /still being generated|generation_in_progress/i,
		message: () =>
			"RAISE is still generating the BRD and SRS for this project. Please don't send your message again: wait a few minutes, then select Check documents.",
	},
	{
		pattern: /user stories not found/i,
		message: () =>
			"No user stories are available for this project yet. Use Generate user stories to create them.",
	},
	{
		pattern: /missing (user )?message/i,
		message: () => "Please enter an answer before sending.",
	},
	{
		pattern: /missing conversation/i,
		message: () =>
			"There are no saved requirements for this project yet. Complete the requirements intake in the Requirements tab first.",
	},
	{
		pattern: /'([\w ]+)' is a required property/i,
		message: (m) =>
			`${humanizeField(m[1])} is required. Please fill in all required fields and try again.`,
	},
	{
		pattern: /is not of type '?\w+'? - '([\w ]+)'/i,
		message: (m) =>
			`${humanizeField(m[1])} has an invalid value. Please check it and try again.`,
	},
	{
		pattern: /request ?body is required/i,
		message: () =>
			"Please provide the required information before proceeding.",
	},
	{
		pattern: /no (images?|files?) (were )?(provided|uploaded|selected)/i,
		message: () => "Please choose at least one image to upload.",
	},
];

const STATUS_MESSAGES: Record<number, string> = {
	400: "Some of the information sent was invalid. Please check your input and try again.",
	401: "Your session has expired. Please log in again.",
	403: "You don't have permission to perform this action. Contact your administrator if you need access.",
	404: "The requested information could not be found. It may have been removed.",
	405: "This action isn't available. Please refresh the page and try again.",
	408: "The server took too long to respond. Please try again.",
	409: "This change conflicts with the latest data. Refresh the page and try again.",
	413: "The file is too large to upload. Please choose a smaller file.",
	415: "This file type isn't supported. Please upload an image file.",
	422: "Some of the information provided is invalid. Please review your input and try again.",
	429: "Too many requests in a short time. Please wait a moment and try again.",
	500: "We couldn't process your request right now. Please try again in a moment.",
	502: "The RAISE server is temporarily unavailable. Please try again in a few minutes.",
	503: "The RAISE server is temporarily unavailable. Please try again in a few minutes.",
	504: "The server took too long to respond. Please try again in a few minutes.",
};

const statusMessage = (status: number) =>
	STATUS_MESSAGES[status] ??
	(status >= 500
		? STATUS_MESSAGES[500]
		: status >= 400
			? STATUS_MESSAGES[400]
			: GENERIC_ERROR_MESSAGE);

/** Pull a human-readable message out of the backend's error body, if it sent one. */
const extractBackendMessage = (data: unknown): string | undefined => {
	if (typeof data === "string") {
		const text = data.trim();
		// Ignore HTML error pages (proxies, load balancers).
		return text && !text.startsWith("<") ? text.slice(0, 500) : undefined;
	}

	if (data && typeof data === "object") {
		const body = data as Record<string, unknown>;
		// Backend shapes: { error }, { response } (chat), { detail } / { title } (validation), { message }
		for (const key of ["error", "response", "detail", "message", "title"]) {
			const value = body[key];
			if (typeof value === "string" && value.trim()) return value.trim();
		}
	}

	return undefined;
};

const safeBody = (data: unknown) => {
	if (data === undefined || data === null || data === "") return undefined;
	try {
		const text = typeof data === "string" ? data : JSON.stringify(data);
		return text.length > 1000 ? `${text.slice(0, 1000)}…` : text;
	} catch {
		return String(data);
	}
};

export const userMessageForStatus = (
	status: number,
	backendMessage?: string,
): string => {
	if (backendMessage) {
		for (const known of KNOWN_BACKEND_MESSAGES) {
			const match = backendMessage.match(known.pattern);
			if (match) return known.message(match);
		}
	}

	return statusMessage(status);
};

const describeRequest = (config?: InternalAxiosRequestConfig) => {
	const started = (config as { metadata?: { startedAt?: number } } | undefined)
		?.metadata?.startedAt;

	return {
		method: (config?.method ?? "get").toUpperCase(),
		endpoint: `${config?.baseURL ?? ""}${config?.url ?? ""}`,
		durationMs: started ? Math.round(performance.now() - started) : undefined,
		timestamp: new Date().toISOString(),
	};
};

/** Developer diagnostics: console only, never rendered. Headers (tokens) are not logged. */
export const reportApiError = (error: ApiError) => {
	const d = error.diagnostics;
	console.groupCollapsed(
		`[RAISE API] ${d.method} ${d.endpoint} → ${d.status ?? error.kind.toUpperCase()}`,
	);
	console.error("User message:", error.message);
	console.error("Diagnostics:", d);
	console.groupEnd();
};

export const toApiError = (error: AxiosError): ApiError => {
	const request = describeRequest(error.config);

	if (!error.response) {
		const isTimeout =
			error.code === "ECONNABORTED" || error.code === "ETIMEDOUT";
		const offline = typeof navigator !== "undefined" && !navigator.onLine;

		return new ApiError(
			isTimeout
				? "The server took too long to respond. Please try again. If this keeps happening, try again in a few minutes."
				: offline
					? "You appear to be offline. Please check your internet connection and try again."
					: "Unable to connect to the RAISE server. Please check your internet connection and try again.",
			isTimeout ? "timeout" : "network",
			{ ...request, code: error.code },
		);
	}

	const { status, data } = error.response;
	const backendMessage = extractBackendMessage(data);

	return new ApiError(userMessageForStatus(status, backendMessage), "http", {
		...request,
		status,
		code: error.code,
		backendMessage,
		responseBody: safeBody(data),
	});
};

export const invalidResponseError = (
	config: InternalAxiosRequestConfig | undefined,
	status: number,
	data: unknown,
	reason: string,
) =>
	new ApiError(
		"The server sent an unexpected response. Please try again. If the problem continues, contact your administrator.",
		"invalid-response",
		{
			...describeRequest(config),
			status,
			backendMessage: reason,
			responseBody: safeBody(data),
		},
	);

/** Throws if a successful response is missing a field the UI depends on. */
export function requireFields<T extends object>(
	data: T,
	fields: (keyof T)[],
	endpoint: string,
): T {
	const missing = fields.filter(
		(field) => data?.[field] === undefined || data?.[field] === null,
	);

	if (missing.length) {
		const error = new ApiError(
			"The server sent an incomplete response. Please try again. If the problem continues, contact your administrator.",
			"invalid-response",
			{
				method: "-",
				endpoint,
				backendMessage: `Missing field(s): ${missing.join(", ")}`,
				responseBody: safeBody(data),
				timestamp: new Date().toISOString(),
			},
		);
		reportApiError(error);
		throw error;
	}

	return data;
}

/**
 * The only way UI code should turn an error into text.
 * API errors already carry a safe message; anything else (JavaScript
 * exceptions, unknown values) is replaced by a safe fallback.
 */
export const getErrorMessage = (
	error: unknown,
	fallback: string = GENERIC_ERROR_MESSAGE,
): string => {
	if (error instanceof ApiError) return error.message;

	if (error) {
		console.error("[RAISE] Unexpected error:", error);
	}

	return fallback;
};

export const getErrorStatus = (error: unknown) =>
	error instanceof ApiError ? error.status : undefined;

/** Retry only failures that may succeed on a second attempt. */
export const isRetryableError = (error: unknown) =>
	error instanceof ApiError &&
	(error.kind === "network" ||
		error.kind === "timeout" ||
		(error.status !== undefined && error.status >= 500));
