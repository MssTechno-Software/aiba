import { useMutation, useQuery } from "@tanstack/react-query";

import apiClient from "./axios";
import { invalidResponseError, reportApiError, requireFields } from "./errors";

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

const useRequirementsIntake = () =>
	useMutation({
		mutationFn: ({ projectId, message }: { projectId: string | number; message: string }) =>
			(
				apiClient.post(
					`/requirements-intake/${projectId}`,
					// The backend requires the exact lower-case key `message`.
					{ message, disableKeyTransform: true },
					{ timeout: INTAKE_TIMEOUT_MS },
				) as Promise<unknown>
			).then((res) => validateIntake(res)),
	});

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
 * Shared, cached BRD/SRD links for a project. Fetched once per project visit
 * (to discover documents generated earlier) and again only when the intake
 * reports new documents; tab switches and remounts reuse the cache.
 * A 404 means no BRD/SRD has been generated yet.
 */
const useBrdSrdLinks = (projectId: string | undefined, enabled = true) =>
	useQuery({
		queryKey: ["brd-srd-links", projectId],
		queryFn: () => getBrdSrdLinks(projectId as string),
		enabled: !!projectId && enabled,
		retry: false,
		staleTime: Infinity,
		refetchOnWindowFocus: false,
		refetchOnMount: false,
	});

export const requirementsServices = { useRequirementsIntake, useBrdSrdLinks };
