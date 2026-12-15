import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import apiClient from "./axios";
import { getErrorStatus, requireFields } from "./errors";

export type ProjectType = {
	projectID: string | number;
	projectName: string;
	createdBy: string;
	clientName?: string;
	projectManager?: string;
	productOwner?: string;
	businessAnalysts?: string;
	startDate?: string;
	endDate?: string;
	status?: string;
};

// Fields the backend accepts on POST/PUT /project. It rejects null values,
// so empty fields are left out instead of being sent back as null.
const EDITABLE_PROJECT_FIELDS = [
	"projectName",
	"createdBy",
	"clientName",
	"projectManager",
	"productOwner",
	"businessAnalysts",
	"startDate",
	"endDate",
	"status",
] as const;

const toProjectPayload = (project: ProjectType) =>
	EDITABLE_PROJECT_FIELDS.reduce(
		(acc, key) => {
			const value = project[key];
			if (value !== null && value !== undefined && value !== "") {
				acc[key] = value;
			}
			return acc;
		},
		{} as Record<string, string>,
	);

const useCreateProject = () => {
	const queryClient = useQueryClient();

	return useMutation({
		mutationFn: (project: ProjectType) =>
			apiClient
				.post<{ message: string; projectID: ProjectType["projectID"] }>(
					"/project",
					toProjectPayload(project),
				)
				.then((res) =>
					requireFields(
						// @ts-expect-error -- the response interceptor returns the body, not AxiosResponse
						res as { message: string; projectID: ProjectType["projectID"] },
						["projectID"],
						"POST /project",
					),
				),
		onMutate: async (newProject) => {
			// Cancel outgoing re-fetches to avoid overwriting optimistic update
			await queryClient.cancelQueries({ queryKey: ["projects"] });
			// Get current projects
			const previousProjects = queryClient.getQueryData<{
				data: ProjectType[];
			}>(["projects"]);
			// Optimistically update projects list
			queryClient.setQueryData(
				["projects"],
				(old: ProjectType[] | undefined) => [...(old || []), newProject],
			);

			return { previousProjects };
		},
		onError: (_err, _variables, context) => {
			// If mutation fails, roll back to previous state, then reload the
			// real list (the rollback is a no-op when the list was not loaded yet).
			queryClient.setQueryData(["projects"], context?.previousProjects);
			queryClient.invalidateQueries({ queryKey: ["projects"] });
		},
		onSuccess: (data, variables, context) => {
			queryClient.cancelQueries({ queryKey: ["projects"] });

			const newProject = {
				...variables,
				projectID: data.projectID,
			};

			queryClient.setQueryData(
				["projects"],
				// @ts-expect-error
				[...(context?.previousProjects || []), newProject],
			);

			queryClient.invalidateQueries({ queryKey: ["projects"] });
		},
	});
};

const useGetProjects = () =>
	useQuery({
		queryKey: ["projects"],
		queryFn: () =>
			apiClient
				.get<{ projects: ProjectType[] }>("/projects")
				.then((res) => {
					const body = requireFields(
						res as unknown as { projects: ProjectType[] },
						["projects"],
						"GET /projects",
					);
					return Array.isArray(body.projects) ? body.projects : [];
				}),
		// GET /projects is the source of truth. Reopening the dashboard reuses the
		// list for a minute, then loads it again; create/delete reload it at once.
		staleTime: 60_000,
		refetchOnWindowFocus: false,
	});

const useGetProjectById = (id?: string) =>
	useQuery({
		queryKey: ["project", id],
		queryFn: ({ queryKey }) =>
			apiClient.get(`/project/${queryKey[1]}`) as Promise<ProjectType>,
		enabled: !!id,
		retry: false,
		refetchOnWindowFocus: false,
		refetchOnMount: false,
		refetchOnReconnect: false,
		refetchInterval: false,
		refetchIntervalInBackground: false,
	});

// Saves edits, then applies them to the cached list and project locally once
// the backend confirms — no optimistic change, no refetch, no page reload.
const useUpdateProject = () => {
	const queryClient = useQueryClient();

	return useMutation({
		mutationFn: (project: ProjectType) =>
			apiClient.put(
				`/project/${project.projectID}`,
				toProjectPayload(project),
			) as Promise<{ message: string }>,
		onSuccess: (_data, updated) => {
			const isSame = (p: ProjectType) =>
				String(p.projectID) === String(updated.projectID);

			queryClient.setQueryData<ProjectType[]>(["projects"], (old) =>
				old?.map((p) => (isSame(p) ? { ...p, ...updated } : p)),
			);
			queryClient.setQueryData<ProjectType>(
				["project", String(updated.projectID)],
				(old) => (old ? { ...old, ...updated } : old),
			);
		},
	});
};

const useDeleteProject = () => {
	const queryClient = useQueryClient();

	return useMutation({
		mutationFn: (project: ProjectType) =>
			apiClient.delete(`/project/${project.projectID}`),
		onMutate: async (deletedProject) => {
			await queryClient.cancelQueries({ queryKey: ["projects"] });
			const previousProjects = queryClient.getQueryData<{
				data: ProjectType[];
			}>(["projects"]);
			queryClient.setQueryData(
				["projects"],
				(old: ProjectType[] | undefined) =>
					old?.filter(
						(project) => project.projectID !== deletedProject.projectID,
					) || [],
			);
			return { previousProjects };
		},
		onError: (_err, _variables, context) => {
			queryClient.setQueryData(["projects"], context?.previousProjects);
		},
		onSettled: () => {
			queryClient.invalidateQueries({ queryKey: ["projects"] });
		},
	});
};

// Generates the user stories from the project's saved requirements (slow: ~1 min).
// (The same backend call also stores an SRS, which the app no longer uses.)
const useGenerateProjectContent = () => {
	return useMutation({
		mutationFn: (projectId: string | number) =>
			apiClient.post(`/generate-all-content/${projectId}`, undefined, {
				// AI generation usually takes about a minute and can take several.
				timeout: 10 * 60_000,
			}) as Promise<{
				message: string;
				srs: Record<string, unknown>;
			}>,
	});
};

export type UserStoriesType = {
	epics: {
		epic: string;
		details: {
			userStories: {
				userStory: string;
				story: string;
				acceptanceCriteria: string[];
			}[];
		};
	}[];
};

// null while no user stories have been generated (the backend answers 404).
// Cached until "Generate user stories" invalidates it.
const useGetUserStories = (projectId?: string | number, enabled = true) =>
	useQuery({
		queryKey: ["user-stories", projectId],
		queryFn: () =>
			(
				apiClient.get(`/get-user-story/${projectId}`) as Promise<{
					data: UserStoriesType;
				}>
			).then(
				(res) => {
					const data = requireFields(res, ["data"], "GET /get-user-story").data;
					// Guard the shape the UI renders, so bad data shows an error instead of crashing the page.
					if (!Array.isArray(data?.epics)) {
						requireFields({} as { epics?: unknown }, ["epics"], "GET /get-user-story");
					}
					return data;
				},
				(error) => {
					if (getErrorStatus(error) === 404) return null;
					throw error;
				},
			),
		enabled: !!projectId && enabled,
		retry: false,
		staleTime: Infinity,
	});

export const projectsServices = {
	useCreateProject,
	useGetProjects,
	useGetProjectById,
	useUpdateProject,
	useDeleteProject,
	useGenerateProjectContent,
	useGetUserStories,
};
