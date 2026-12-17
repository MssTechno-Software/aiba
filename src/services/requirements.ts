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
import { DOC_KEYS, DOCUMENT_TYPES } from "~/lib/document-types";
import { documentDrafts } from "~/lib/document-drafts";

/*
 * BRD / SRS requirements intake (backend `documents` module).
 *
 * The UI calls the second document the SRS. The backend's internal name for it
 * is "SRC" (the `src` field and `src_download_link`); see
 * ~/lib/document-types for the mapping.
 *
 * POST /requirements-intake/{project_id}
 *   body { message, force_generate, regenerate }  (snake_case keys, booleans always sent)
 *   force_generate: skip the "enough information" check (explicit "Generate now").
 *   regenerate:     rebuild from scratch, overwriting editor edits (explicit "Regenerate").
 *   Neither set:    saved documents that already match are returned without AI cost.
 *   → status "need_more_info":      clarifying_questions, missing_areas, summary_of_understanding
 *   → status "documents_generated": brd, src (structured documents), summary_of_understanding,
 *     quality { BRD | SRC: { score, target, passed, remaining_issues } } (may be below target)
 *   → status "documents_already_generated": message, brd_download_link, src_download_link
 *     (the documents exist and the message asked for no change, e.g. "Hi")
 *   → 409 status "generation_in_progress": an earlier request is still generating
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
			/** quality.BRD / quality.SRC (read with documentQuality()). Documents are
			 *  generated even when a score is below its target. */
			quality?: Record<string, unknown>;
	  }
	| {
			/** The documents exist and the message asked for no change (e.g. a greeting). */
			status: "documents_already_generated";
			message?: string;
			brdDownloadLink?: string;
			srcDownloadLink?: string;
	  };

/** One document's quality check, exactly as the backend reported it. */
export type DocumentQuality = {
	score?: number | string;
	target?: number | string;
	/** The backend's verdict; undefined when it did not send a boolean. */
	passed?: boolean;
	/** Every remaining issue, in the backend's order and wording. */
	remainingIssues: string[];
};

const findKey = (obj: Record<string, unknown>, ...names: string[]) => {
	const wanted = names.map((n) => n.toLowerCase().replace(/_/g, ""));
	const key = Object.keys(obj).find((k) => wanted.includes(k.toLowerCase().replace(/_/g, "")));
	return key === undefined ? undefined : obj[key];
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
	!!value && typeof value === "object" && !Array.isArray(value);

/** An issue as text: strings as sent; objects as their values joined ("FR-004: Add …"). */
const issueText = (issue: unknown): string => {
	if (typeof issue === "string") return issue;
	if (typeof issue === "number" || typeof issue === "boolean") return String(issue);
	if (isRecord(issue)) {
		return Object.values(issue)
			.filter((v) => v !== null && v !== undefined && v !== "")
			.map((v) => (typeof v === "object" ? JSON.stringify(v) : String(v)))
			.join(": ");
	}
	return "";
};

/**
 * quality.BRD / quality.SRC of a documents_generated response, or null when
 * the backend sent none. Values are read, never calculated. Lookups ignore key
 * case and underscores: the API client camel-cases response keys ("BRD" →
 * "bRD", "remaining_issues" → "remainingIssues").
 */
export function documentQuality(response: unknown, backendType: "BRD" | "SRC"): DocumentQuality | null {
	if (!isRecord(response)) return null;
	const quality = findKey(response, "quality");
	if (!isRecord(quality)) return null;
	const entry = findKey(quality, backendType);
	if (!isRecord(entry)) return null;
	const scalar = (value: unknown) =>
		typeof value === "number" || (typeof value === "string" && value.trim()) ? (value as number | string) : undefined;
	const passed = findKey(entry, "passed");
	const issues = findKey(entry, "remaining_issues");
	return {
		score: scalar(findKey(entry, "score")),
		target: scalar(findKey(entry, "target")),
		passed: typeof passed === "boolean" ? passed : undefined,
		remainingIssues: Array.isArray(issues) ? issues.map(issueText).filter(Boolean) : [],
	};
}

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
	if (data.status === "documents_already_generated") {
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

/**
 * What an intake request asks for. Each is a separate, explicit user action:
 * - submit: a requirements message or answers; the backend decides whether it
 *   has enough information, and returns saved documents unchanged (no AI cost)
 *   when they already match the requirements.
 * - force: generate now, skipping the "enough information" check.
 * - regenerate: rebuild the BRD and SRS from scratch, overwriting edits saved
 *   in the editor.
 */
export type IntakeMode = "submit" | "force" | "regenerate";

export type IntakeVariables = {
	projectId: string | number;
	message: string;
	/** Default "submit". */
	mode?: IntakeMode;
};

/** Body of POST /requirements-intake: exact snake_case keys, strict booleans. */
export const intakeRequestBody = (message: string, mode: IntakeMode = "submit") => ({
	message,
	force_generate: mode === "force",
	regenerate: mode === "regenerate",
});

const useRequirementsIntake = () => {
	const queryClient = useQueryClient();

	return useMutation({
		mutationFn: ({ projectId, message, mode = "submit" }: IntakeVariables) => {
			const text = message.trim();
			if (!text || projectId === "" || projectId === undefined || projectId === null) {
				// Never send a request the backend would reject (message is required).
				return Promise.reject(
					new ApiError("Enter your requirements before sending.", "invalid-response", {
						method: "POST",
						endpoint: ENDPOINT,
						backendMessage: !text ? "Empty message" : "Missing project id",
						timestamp: new Date().toISOString(),
					}),
				);
			}
			return (
				apiClient.post(
					`/requirements-intake/${projectId}`,
					// Sent exactly as written: the backend expects lower-case snake_case keys.
					{ ...intakeRequestBody(text, mode), disableKeyTransform: true },
					{ timeout: INTAKE_TIMEOUT_MS },
				) as Promise<unknown>
			).then((res) => validateIntake(res));
		},
		onSuccess: (response, { projectId, mode }) => {
			const linksKey = brdSrdLinksKey(projectId);
			if (response.status === "documents_generated") {
				// A regeneration overwrote the saved documents: unsaved editor drafts
				// were made on the old content and must not be saved over the new one.
				if (mode === "regenerate") {
					for (const docKey of DOC_KEYS) documentDrafts.clear(String(projectId), docKey);
				}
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
			} else if (response.status === "documents_already_generated") {
				// Nothing changed, so loaded documents and drafts stay. Only fill in
				// links the page does not have yet, from this response when it sent
				// them (no extra request), otherwise with one links request.
				const current = queryClient.getQueryData<BrdSrdLinks | null>(linksKey);
				if (!current?.brdDownloadLink || !current?.srcDownloadLink) {
					const brdDownloadLink = nonEmpty(response.brdDownloadLink);
					const srcDownloadLink = nonEmpty(response.srcDownloadLink);
					if (brdDownloadLink || srcDownloadLink) {
						queryClient.setQueryData<BrdSrdLinks>(linksKey, {
							...current,
							brdDownloadLink: brdDownloadLink ?? current?.brdDownloadLink,
							srcDownloadLink: srcDownloadLink ?? current?.srcDownloadLink,
						});
					} else {
						void queryClient
							.fetchQuery({ queryKey: linksKey, queryFn: () => fetchBrdSrdLinks(projectId), staleTime: 0 })
							.catch(() => undefined);
					}
				}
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
// After an interruption the app asks the backend (the source of truth) once
// what happened: no polling. That one check prevents sending (and paying for)
// the same message twice when the backend did receive it.
// ---------------------------------------------------------------------------

/** True for failures where the backend may still have processed the request. */
export const isInterruptedRequest = (error: unknown) =>
	error instanceof ApiError &&
	(error.kind === "timeout" ||
		error.kind === "network" ||
		error.status === 502 ||
		error.status === 503 ||
		error.status === 504);

/**
 * 409 { status: "generation_in_progress" }: an earlier request for this project
 * is still generating the documents. The message was not accepted; resending
 * only gets the same answer, so the user checks for the documents instead.
 */
export const isGenerationInProgress = (error: unknown) =>
	error instanceof ApiError &&
	error.status === 409 &&
	/still being generated|generation_in_progress/i.test(error.backendMessage ?? "");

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
 * seconds later, so the SRS is checked first: while it is missing, the check
 * costs one request instead of two.
 */
const bothDocumentsExist = async (projectId: string | number) =>
	(await documentExists(projectId, "SRC")) && (await documentExists(projectId, "BRD"));

/**
 * Asks the backend once what happened to an intake message whose request
 * failed with a gateway error or timeout. One request, plus two more only when
 * the message was saved and the documents did not exist before. No polling.
 */
export async function checkInterruptedIntake({
	projectId,
	message,
	savedCountBefore,
	hadDocumentsBefore,
}: {
	projectId: string | number;
	message: string;
	/** How many times this exact message was in the conversation before sending. */
	savedCountBefore: number;
	hadDocumentsBefore: boolean;
}): Promise<IntakeRecoveryResult> {
	try {
		const messageSaved =
			countSavedMessage(await fetchConversation(projectId), message) > savedCountBefore;
		// Existing documents are updated in place and the backend gives no signal
		// for when that finishes, so their state is unknown here.
		if (!messageSaved || hadDocumentsBefore) return { messageSaved, documentsReady: false };
		return { messageSaved, documentsReady: await bothDocumentsExist(projectId) };
	} catch {
		// The check itself failed: report the original error, nothing was confirmed.
		return { messageSaved: false, documentsReady: false };
	}
}

export const requirementsServices = { useRequirementsIntake, useBrdSrdLinks, fetchBrdSrdLinks };
