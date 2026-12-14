import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import apiClient from "./axios";

export type ProjectType = {
	projectID: string;
	projectName: string;
	createdBy: string;
	createdAt: string;
	clientName?: string;
	projectManager?: string;
	productOwner?: string;
	businessAnalysts?: string;
	startDate?: string;
	endDate?: string;
	status?: string;
};

const useCreateProject = () => {
	const queryClient = useQueryClient();

	return useMutation({
		mutationFn: (project: ProjectType) =>
			apiClient
				.post<{ message: string; projectID: ProjectType["projectID"] }>(
					"/project",
					project,
				)
				.then(
					(res) =>
						// @ts-expect-error
						res as { message: string; projectID: ProjectType["projectID"] },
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
			// If mutation fails, roll back to previous state
			queryClient.setQueryData(["projects"], context?.previousProjects);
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
				// @ts-ignore
				.then((res) => res.projects as ProjectType[]),
		refetchOnWindowFocus: false,
		refetchOnMount: false,
	});

const useGetProjectById = (id?: string) =>
	useQuery({
		queryKey: ["project", id],
		queryFn: ({ queryKey }) => apiClient.get(`/projects/${queryKey[1]}`),
		enabled: !!id,
		refetchOnWindowFocus: false,
		refetchOnMount: false,
		refetchOnReconnect: false,
		refetchInterval: false,
		refetchIntervalInBackground: false,
	});

const useUpdateProject = () => {
	const queryClient = useQueryClient();

	return useMutation({
		mutationFn: (project: ProjectType) =>
			apiClient.put(`/project/${project.projectID}`, project),
		onMutate: async (updatedProject) => {
			await queryClient.cancelQueries({ queryKey: ["projects"] });
			const previousProjects = queryClient.getQueryData<{
				data: ProjectType[];
			}>(["projects"]);
			queryClient.setQueryData(
				["projects"],
				(old: ProjectType[] | undefined) =>
					old?.map((project) =>
						project.projectID === updatedProject.projectID
							? updatedProject
							: project,
					) || [],
			);
			return { previousProjects };
		},
		onError: (_err, _variables, context) => {
			queryClient.setQueryData(["projects"], context?.previousProjects);
		},
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: ["projects"] });
		},
	});
};

const useGetProjectSRSDocument = () =>
	useMutation({
		mutationFn: (id: string) =>
			apiClient.get(`/project/${id}/content/documentation/SRS`),
	});

const useGetProjectDocuments = () =>
	useMutation({
		mutationFn: (id: string | number) =>
			apiClient.get(`/project/${id}/download`) as Promise<{
				downloadableUrl: string;
			}>,
	});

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
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: ["projects"] });
		},
	});
};

const useCreateProjectSession = () => {
	return useMutation({
		mutationFn: (projectId: string) =>
			apiClient.post(`/create_session/${projectId}`),
	});
};

const useGenerateProjectContent = () => {
	return useMutation({
		mutationFn: (projectId: string) =>
			apiClient.post(`/project/${projectId}/content`),
	});
};

export const projectsServices = {
	useCreateProject,
	useGetProjects,
	useGetProjectById,
	useUpdateProject,
	useDeleteProject,
	useGetProjectSRSDocument,
	useGetProjectDocuments,
	useCreateProjectSession,
	useGenerateProjectContent,
};
