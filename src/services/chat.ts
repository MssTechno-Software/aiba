import { useQuery } from "@tanstack/react-query";

import apiClient from "./axios";
import { requireFields } from "./errors";

type GetChatHistoryRequestType = string | number | undefined;

// GET /conversation/{id} → { conversation: [{ Q, A }] } (keys camel-cased by the client).
// The backend records every requirements-intake message here as
// { Q: "User requirement message", A: <message> }. Projects created before the
// BRD & SRS workflow may also hold answers from the retired interview.
export type ConversationEntryType = { q: string; a: string };

type GetChatHistoryResponseType = {
	conversation: ConversationEntryType[];
};

const useGetChatHistory = (projectId: GetChatHistoryRequestType) => {
	return useQuery({
		queryKey: ["chat-history", projectId],
		queryFn: ({ queryKey: [, projectId] }) =>
			(
				apiClient.get(
					`/conversation/${projectId}`,
				) as Promise<GetChatHistoryResponseType>
			).then((res) => requireFields(res, ["conversation"], "GET /conversation")),
		enabled: !!projectId,
		// Loaded once per project while the app is open. New intake messages are
		// added to this cache by the intake mutation, so revisits need no request.
		staleTime: Infinity,
	});
};

export const chatServices = {
	useGetChatHistory,
};
