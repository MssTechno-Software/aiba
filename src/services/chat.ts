import { useMutation, useQuery } from "@tanstack/react-query";

import apiClient from "./axios";

export type MessageType = any;
export type AnswerType =
	| {
			followUp: boolean;
			followUpQuestion: string;
	  }
	| {
			question: string;
	  }
	| {
			question: null;
			message: string;
			conversation_history: string;
	  };

type GetChatHistoryRequestType = string | number | undefined;

type GetChatHistoryResponseType = {
	projectId?: string | number;
	conversationHistory: { conversation: string }[];
};

type SaveChatHistoryRequestType = {
	projectId?: string | number;
	conversation: {
		[key: string]: string;
	};
};

type SaveChatHistoryResponseType = {
	conversation_history: string;
};

const useGetChatHistory = (projectId: GetChatHistoryRequestType) => {
	return useQuery({
		queryKey: ["chat-history", projectId],
		queryFn: ({ queryKey: [, projectId] }) =>
			apiClient.get(
				`/conversation/${projectId}`,
			) as Promise<GetChatHistoryResponseType>,
		enabled: projectId !== undefined || projectId !== null,
	});
};

const useSaveChatHistory = () => {
	return useMutation({
		mutationFn: (data: SaveChatHistoryRequestType) =>
			apiClient.post<SaveChatHistoryResponseType>(
				`/conversation/${data.projectId}`,
				{
					conversation: data.conversation,
					disableKeyTransform: true,
				},
			),
	});
};

const useStartChat = () => {
	return useMutation({
		mutationFn: (projectId: string | number) =>
			apiClient.post(`/chat/${projectId}/start`) as Promise<{
				response: string;
			}>,
	});
};

const useSendMessage = () => {
	return useMutation({
		mutationFn: ({
			projectId,
			...rest
		}: {
			projectId: string;
			User_message: string;
		}) =>
			apiClient.post(`/chat/${projectId}/message`, {
				...rest,
			}) as Promise<{
				response: string;
			}>,
	});
};

const useResetChat = () => {
	return useMutation({
		mutationFn: (projectId: string) => apiClient.post(`/reset/${projectId}`),
	});
};

export const chatServices = {
	useGetChatHistory,
	useSaveChatHistory,
	useSendMessage,
	useResetChat,
	useStartChat,
};
