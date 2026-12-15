import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import apiClient from "./axios";
import type { ConversationEntryType } from "./chat";
import { getErrorStatus, invalidResponseError, reportApiError, requireFields } from "./errors";

/*
 * BRD / SRD requirements intake (backend `documents` module).
 *
 * POST /requirements-intake/{project_id}  body { message }  (lower-case key)
 *   → status "need_more_info":      clarifying_questions, missing_areas, summary_of_understanding
 *   → status "documents_generated": brd, srd (structured documents), summary_of_understanding
 * GET  /documentation/BRD-SRD/{project_id}
 *   → brd_download_link, srd_download_link   (404 until a BRD has been generated)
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
			srd: Record<string, unknown>;
	  };

export type BrdSrdLinks = {
	brdDownloadLink: string;
	srdDownloadLink: string;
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
	if (data.status === "documents_generated" && isObject(data.brd) && isObject(data.srd)) {
		return data as RequirementsIntakeResponse;
	}

	const error = invalidResponseError(
		undefined,
		200,
		JSON.stringify(data).slice(0, 300),
		`${ENDPOINT}: unexpected status or missing clarifying_questions / brd / srd`,
	);
	reportApiError(error);
	throw error;
}

/** Cache keys shared by the project page, the dashboard and the intake. */
export const brdSrdLinksKey = (projectId: string | number) => ["brd-srd-links", String(projectId)];
const chatHistoryKey = (projectId: string | number) => ["chat-history", String(projectId)];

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
		onSuccess: (response, { projectId, message }) => {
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
			} else {
				// Still collecting requirements, so no documents exist yet. Record that,
				// so the links are not requested just to receive a 404.
				queryClient.setQueryData<BrdSrdLinks | null>(linksKey, (old) =>
					old === undefined ? null : old,
				);
			}
			// The backend saved this message in the conversation; mirror it in the
			// cache instead of re-downloading the conversation on every visit.
			queryClient.setQueryData<{ conversation: ConversationEntryType[] }>(
				chatHistoryKey(projectId),
				(old) => ({
					conversation: [
						...(old?.conversation ?? []),
						{ q: INTAKE_MESSAGE_LABEL, a: message },
					],
				}),
			);
		},
	});
};

/** Builds both Word documents on the server and returns their links. */
export const getBrdSrdLinks = (projectId: string | number) =>
	(
		apiClient.get(`/documentation/BRD-SRD/${projectId}`, {
			timeout: LINKS_TIMEOUT_MS,
		}) as Promise<BrdSrdLinks>
	).then((res) =>
		requireFields(res, ["brdDownloadLink", "srdDownloadLink"], "GET /documentation/BRD-SRD"),
	);

/**
 * Links, or null while no BRD/SRD has been generated (the backend answers 404).
 * "Not generated yet" is a normal state, so it is cached like any other result.
 */
const fetchBrdSrdLinks = (projectId: string | number) =>
	getBrdSrdLinks(projectId).catch((error) => {
		if (getErrorStatus(error) === 404) return null;
		throw error;
	});

/**
 * Shared, cached BRD/SRD links for a project: requested at most once per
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

export const requirementsServices = { useRequirementsIntake, useBrdSrdLinks, fetchBrdSrdLinks };
