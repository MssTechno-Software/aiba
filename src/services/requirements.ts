import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import apiClient from "./axios";
import type { ConversationEntryType } from "./chat";
import {
	ApiError,
	getErrorStatus,
	invalidResponseError,
	reportApiError,
	requireFields,
} from "./errors";
import { DOCUMENT_TYPES } from "~/lib/document-types";

/*
 * BRD / SRS requirements intake (backend `documents` module).
 *
 * The UI calls the second document the SRS. The backend's internal name for it
 * is "SRC" (the `src` field and `src_download_link`); see
 * ~/lib/document-types for the mapping.
 *
 * POST /requirements-intake/{project_id}  body { message }  (lower-case key)
 *   → status "need_more_info":      clarifying_questions, missing_areas, summary_of_understanding
 *   → status "documents_generated": brd, src (structured documents), summary_of_understanding
 * GET  /documentation/BRD-SRC/{project_id}
 *   → brd_download_link, src_download_link   (404 until both documents exist)
 *
 * The backend combines every message with the project's saved conversation
 * (older projects may also hold retired interview answers), and records each message in the saved conversation as
 * { Q: "User requirement message", A: <message> }.
 * Response keys arrive camel-cased by the API client.
 */

/** Label the backend gives intake messages inside GET /conversation. */
export const INTAKE_MESSAGE_LABEL = "User requirement message";

export type RequirementsIntakeResponse =
	| {
			status: "need_more_info";
			message?: string;
			summaryOfUnderstanding?: string;
			missingAreas?: string[];
			clarifyingQuestions: string[];
			nextAction?: string;
	  }
	| {
			status: "documents_generated";
			message?: string;
			summaryOfUnderstanding?: string;
			brd: Record<string, unknown>;
			src: Record<string, unknown>;
	  };

/**
 * Word file links. The backend currently answers 404 unless both documents
 * exist, but a response carrying only one link is accepted, so the available
 * document still opens. Use documentLink() to read a link.
 */
export type BrdSrdLinks = {
	brdDownloadLink?: string;
	srcDownloadLink?: string;
	message?: string;
};

// Document generation took ~40 s in testing; allow generous headroom.
const INTAKE_TIMEOUT_MS = 5 * 60_000;
const LINKS_TIMEOUT_MS = 2 * 60_000;

const ENDPOINT = "POST /requirements-intake";

function validateIntake(res: unknown): RequirementsIntakeResponse {
	const data = requireFields(res as Record<string, unknown>, ["status"], ENDPOINT);
	const isObject = (v: unknown) => !!v && typeof v === "object" && !Array.isArray(v);

	if (data.status === "need_more_info" && Array.isArray(data.clarifyingQuestions)) {
		return data as RequirementsIntakeResponse;
	}
	if (data.status === "documents_generated" && isObject(data.brd) && isObject(data.src)) {
		return data as RequirementsIntakeResponse;
	}

	const error = invalidResponseError(
		undefined,
		200,
		JSON.stringify(data).slice(0, 300),
		`${ENDPOINT}: unexpected status or missing clarifying_questions / brd / src`,
	);
	reportApiError(error);
	throw error;
}

/** Cache keys shared by the project page, the dashboard and the intake. */
export const brdSrdLinksKey = (projectId: string | number) => ["brd-srd-links", String(projectId)];
const chatHistoryKey = (projectId: string | number) => ["chat-history", String(projectId)];
/** Prefix of every editable-document query of a project (see ./documents). */
const documentsKey = (projectId: string | number) => ["document", String(projectId)];

const useRequirementsIntake = () => {
	const queryClient = useQueryClient();

	return useMutation({
		mutationFn: ({ projectId, message }: { projectId: string | number; message: string }) =>
			(
				apiClient.post(
					`/requirements-intake/${projectId}`,
					// The backend requires the exact lower-case key `message`.
					{ message, disableKeyTransform: true },
					{ timeout: INTAKE_TIMEOUT_MS },
				) as Promise<unknown>
			).then((res) => validateIntake(res)),
		onSuccess: (response, { projectId }) => {
			const linksKey = brdSrdLinksKey(projectId);
			if (response.status === "documents_generated") {
				// The documents now exist: fetch their links once (errors show in the panel).
				void queryClient
					.fetchQuery({
						queryKey: linksKey,
						queryFn: () => fetchBrdSrdLinks(projectId),
						staleTime: 0,
					})
					.catch(() => undefined);
				// Any BRD / SRS content loaded earlier is now out of date.
				void queryClient.invalidateQueries({ queryKey: documentsKey(projectId) });
			} else {
				// Still collecting requirements, so no documents exist yet. Record that,
				// so the links are not requested just to receive a 404.
				queryClient.setQueryData<BrdSrdLinks | null>(linksKey, (old) =>
					old === undefined ? null : old,
				);
			}
			// The backend saved this message in the conversation. Re-read it from the
			// backend (the source of truth) instead of appending a local copy, which
			// duplicated the message when the conversation was still loading.
			void queryClient.invalidateQueries({ queryKey: chatHistoryKey(projectId) });
		},
	});
};

const LINKS_ENDPOINT = "GET /documentation/BRD-SRC";

const nonEmpty = (value: unknown) =>
	typeof value === "string" && value.trim() ? value : undefined;

/** Builds the Word documents on the server and returns their links (at least one). */
export const getBrdSrdLinks = (projectId: string | number) =>
	(
		apiClient.get(`/documentation/BRD-SRC/${projectId}`, {
			timeout: LINKS_TIMEOUT_MS,
		}) as Promise<BrdSrdLinks>
	).then((res) => {
		const links: BrdSrdLinks = {
			...res,
			brdDownloadLink: nonEmpty(res?.brdDownloadLink),
			srcDownloadLink: nonEmpty(res?.srcDownloadLink),
		};
		if (!links.brdDownloadLink && !links.srcDownloadLink) {
			const error = invalidResponseError(
				undefined,
				200,
				JSON.stringify(res ?? null).slice(0, 300),
				`${LINKS_ENDPOINT}: neither brd_download_link nor src_download_link`,
			);
			reportApiError(error);
			throw error;
		}
		return links;
	});

/**
 * The Word file link of one document. Throws a user-safe error when the
 * backend did not provide it, so View, Edit and Download say so plainly.
 */
export function documentLink(
	links: BrdSrdLinks | null | undefined,
	docKey: "brd" | "srs",
): string {
	const link = docKey === "brd" ? links?.brdDownloadLink : links?.srcDownloadLink;
	if (link) return link;
	const short = DOCUMENT_TYPES[docKey].short;
	const error = new ApiError(
		`The ${short} Word file isn't available from the RAISE server, so it can't be opened. Please try again later. If the problem continues, contact your administrator.`,
		"invalid-response",
		{
			method: "GET",
			endpoint: LINKS_ENDPOINT,
			backendMessage: links
				? `No ${docKey === "brd" ? "brd" : "src"}_download_link in the response`
				: "The backend answered 404: it returns the links only when both the BRD and the SRC exist",
			timestamp: new Date().toISOString(),
		},
	);
	reportApiError(error);
	throw error;
}

/**
 * Links, or null while no BRD/SRS has been generated (the backend answers 404).
 * "Not generated yet" is a normal state, so it is cached like any other result.
 */
const fetchBrdSrdLinks = (projectId: string | number) =>
	getBrdSrdLinks(projectId).catch((error) => {
		if (getErrorStatus(error) === 404) return null;
		throw error;
	});

/**
 * Shared, cached BRD/SRS links for a project: requested at most once per
 * project while the app is open, and again only when the intake reports new
 * documents. Tab switches and revisits reuse the cache.
 */
const useBrdSrdLinks = (projectId: string | undefined, enabled = true) =>
	useQuery({
		queryKey: brdSrdLinksKey(projectId ?? ""),
		queryFn: () => fetchBrdSrdLinks(projectId as string),
		enabled: !!projectId && enabled,
		retry: false,
		staleTime: Infinity,
		refetchOnWindowFocus: false,
	});

// ---------------------------------------------------------------------------
// Recovering from an interrupted intake request
//
// Generating the BRD and SRS can take longer than two minutes. In production
// the request goes through the Vercel rewrite, which cancels proxied requests
// after 120 seconds and answers 502/504, even though the backend keeps working
// and saves the documents. Without recovery the app reported a failure that a
// page refresh then "fixed".
//
// The backend saves the message to the conversation within seconds, before the
// analysis finishes, so a saved message alone does not mean the work is done.
// After an interruption the app checks the backend (the source of truth) every
// few seconds, for a limited time, until the documents exist.
// ---------------------------------------------------------------------------

/** True for failures where the backend may still have processed the request. */
export const isInterruptedRequest = (error: unknown) =>
	error instanceof ApiError &&
	(error.kind === "timeout" ||
		error.kind === "network" ||
		error.status === 502 ||
		error.status === 503 ||
		error.status === 504);

const RECOVERY_POLL_MS = 15_000;
const RECOVERY_WINDOW_MS = 4 * 60_000;

export type IntakeRecoveryResult = {
	/** The backend recorded the message in the project conversation. */
	messageSaved: boolean;
	/** The BRD and SRS exist on the backend. */
	documentsReady: boolean;
};

/** How often this exact message already appears in a conversation. */
export const countSavedMessage = (
	conversation: ConversationEntryType[] | undefined,
	message: string,
) =>
	(conversation ?? []).filter(
		(entry) => entry.q === INTAKE_MESSAGE_LABEL && entry.a?.trim() === message.trim(),
	).length;

const fetchConversation = (projectId: string | number) =>
	(
		apiClient.get(`/conversation/${projectId}`) as Promise<{
			conversation?: ConversationEntryType[];
		}>
	).then((res) => (Array.isArray(res?.conversation) ? res.conversation : []));

const documentExists = (projectId: string | number, backendType: "BRD" | "SRC") =>
	apiClient.get(`/documentation/edit/${backendType}/${projectId}`, { preserveKeys: true }).then(
		() => true,
		(error) => {
			if (getErrorStatus(error) === 404) return false;
			throw error;
		},
	);

/**
 * The backend writes the BRD first and the SRS (internally "SRC") a few
 * seconds later, so the SRS is checked first: while it is missing, each poll
 * costs one request instead of two.
 */
const bothDocumentsExist = async (projectId: string | number) =>
	(await documentExists(projectId, "SRC")) && (await documentExists(projectId, "BRD"));

/** Waits between two status checks; ends early when the panel unmounts. */
const pause = (ms: number, signal?: AbortSignal) =>
	new Promise<void>((resolve) => {
		if (signal?.aborted) return resolve();
		const timer = setTimeout(resolve, ms);
		signal?.addEventListener("abort", () => {
			clearTimeout(timer);
			resolve();
		});
	});

/**
 * Asks the backend what happened to an intake message whose request was
 * interrupted. Resolves as soon as the outcome is known, or at the end of the
 * recovery window with whatever the backend had confirmed by then.
 */
export async function recoverInterruptedIntake({
	projectId,
	message,
	savedCountBefore,
	hadDocumentsBefore,
	signal,
}: {
	projectId: string | number;
	message: string;
	/** How many times this exact message was in the conversation before sending. */
	savedCountBefore: number;
	hadDocumentsBefore: boolean;
	signal?: AbortSignal;
}): Promise<IntakeRecoveryResult> {
	const deadline = Date.now() + RECOVERY_WINDOW_MS;
	let messageSaved = false;

	while (!signal?.aborted) {
		try {
			if (!messageSaved) {
				messageSaved =
					countSavedMessage(await fetchConversation(projectId), message) > savedCountBefore;
			}
			if (messageSaved) {
				// Existing documents are updated in place and there is no signal for
				// when that finishes, so the saved message is the confirmation.
				if (hadDocumentsBefore) return { messageSaved, documentsReady: true };
				if (await bothDocumentsExist(projectId)) return { messageSaved, documentsReady: true };
			}
		} catch {
			// The check itself failed (e.g. still offline); try again until the deadline.
		}
		if (Date.now() + RECOVERY_POLL_MS > deadline) break;
		await pause(RECOVERY_POLL_MS, signal);
	}
	return { messageSaved, documentsReady: false };
}

export const requirementsServices = { useRequirementsIntake, useBrdSrdLinks, fetchBrdSrdLinks };
