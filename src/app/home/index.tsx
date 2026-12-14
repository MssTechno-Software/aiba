import { DataTable } from "~/components";
import { projectsServices, ProjectType } from "~/services";
import { Card, CardContent } from "~/components/ui/card";
import { CreateProjectDialog } from "~/components/custom/CreateProjectModal";
import { useNavigate } from "react-router";
import { useAuth } from "~/context";
import { useEffect } from "react";
import { useToast } from "~/hooks/use-toast";

const Home = () => {
	const { toast } = useToast();

	const { user } = useAuth();

	const {
		data: projects,
		isLoading: isLoadingProjects,
		error: projectsError,
	} = projectsServices.useGetProjects();

	const {
		mutateAsync: generateProjectContent,
		isPending: isGeneratingProjectContent,
		error: generateProjectContentError,
	} = projectsServices.useGenerateProjectContent();
	const {
		data: projectDocuments,
		mutate: getProjectDocuments,
		isPending: isLoadingDocuments,
		error: documentsError,
		isSuccess: isSuccessGetProjectDocuments,
	} = projectsServices.useGetProjectDocuments();

	const {
		data: newProject,
		mutateAsync: createProject,
		isPending: isCreatingProject,
		error: createProjectError,
		isSuccess: isSuccessCreateProject,
	} = projectsServices.useCreateProject();
	const {
		mutate: deleteProject,
		isPending: isDeletingProject,
		error: deleteProjectError,
		isSuccess: isSuccessDeleteProject,
	} = projectsServices.useDeleteProject();
	const {
		mutate: updateProject,
		isPending: isUpdatingProject,
		error: updateProjectError,
		isSuccess: isSuccessUpdateProject,
	} = projectsServices.useUpdateProject();
	const { mutate: createProjectSession } =
		projectsServices.useCreateProjectSession();

	const navigate = useNavigate();

	const handleCellClick = (project: ProjectType) => {
		navigate(`/project/${project.projectID}`, {
			state: {
				project,
			},
		});
	};

	const handleUpdateProject = (project: ProjectType) => {
		updateProject(project);
	};

	const handleDelete = (project: ProjectType) => {
		deleteProject(project);
	};

	const handleDownload = (
		project: ProjectType,
		type: "all" | "srs" | "wbs" | "estimate",
	) => {
		if (type === "srs") {
			generateProjectContent(project.projectID).then((res) => {
				if (res) {
					getProjectDocuments(project.projectID);
				}
			});
		}
	};

	const handleCreate = (project: ProjectType) => {
		createProject({ ...project, createdBy: user?.email ?? "" }).then((res) => {
			if (res) {
				createProjectSession(res.projectID);
			}
		});
	};

	useEffect(() => {
		if (isCreatingProject) {
			toast({
				title: "Creating Project",
				description: "Please wait while we create your project",
			});
		}
	}, [isCreatingProject]);

	useEffect(() => {
		if (isDeletingProject) {
			toast({
				title: "Deleting Project",
				description: "Please wait while we delete your project",
			});
		}
	}, [isDeletingProject]);

	useEffect(() => {
		if (isGeneratingProjectContent) {
			toast({
				title: "Generating Project Content",
				description: "Please wait while we generate the project content",
			});
		}
	}, [isGeneratingProjectContent]);

	useEffect(() => {
		if (isLoadingDocuments) {
			toast({
				title: "Loading Documents",
				description: "Please wait while we load the documents",
			});
		}
	}, [isLoadingDocuments]);

	useEffect(() => {
		if (isUpdatingProject) {
			toast({
				title: "Updating Project",
				description: "Please wait while we update your project",
			});
		}
	}, [isUpdatingProject]);

	useEffect(() => {
		if (createProjectError) {
			toast({
				title: "Error",
				description: "Failed to create project",
				variant: "destructive",
			});
		}
	}, [createProjectError]);

	useEffect(() => {
		if (deleteProjectError) {
			toast({
				title: "Error",
				description: "Failed to delete project",
				variant: "destructive",
			});
		}
	}, [deleteProjectError]);

	useEffect(() => {
		if (projectsError) {
			toast({
				title: "Error",
				description: "Failed to fetch projects",
				variant: "destructive",
			});
		}
	}, [projectsError]);

	useEffect(() => {
		if (documentsError) {
			toast({
				title: "Error",
				description: "Failed to fetch documents",
				variant: "destructive",
			});
		}
	}, [documentsError]);

	useEffect(() => {
		if (generateProjectContentError) {
			toast({
				title: "Error",
				description: "Failed to generate project content",
				variant: "destructive",
			});
		}
	}, [generateProjectContentError]);

	useEffect(() => {
		if (updateProjectError) {
			toast({
				title: "Error",
				description: "Failed to update project",
				variant: "destructive",
			});
		}
	}, [updateProjectError]);

	useEffect(() => {
		if (isSuccessCreateProject) {
			toast({
				title: "Success",
				description: "Project created successfully",
			});

			const project = projects?.find(
				(p) => p.projectID === newProject.projectID,
			);

			navigate(`/project/${newProject.projectID}`, {
				state: {
					project,
				},
			});
		}
	}, [isSuccessCreateProject]);

	useEffect(() => {
		if (isSuccessDeleteProject) {
			toast({
				title: "Success",
				description: "Project deleted successfully",
			});
		}
	}, [isSuccessDeleteProject]);

	useEffect(() => {
		if (isSuccessGetProjectDocuments && projectDocuments) {
			const downloadUrl = projectDocuments.downloadableUrl;

			window.open(downloadUrl, "_blank", "noreferrer");

			toast({
				title: "Success",
				description: "Documents fetched successfully",
			});
		}
	}, [isSuccessGetProjectDocuments, projectDocuments]);

	useEffect(() => {
		if (isSuccessUpdateProject) {
			toast({
				title: "Success",
				description: "Project updated successfully",
			});
		}
	}, [isSuccessUpdateProject]);

	return (
		<>
			<div className="flex flex-col gap-8">
				<div className="flex items-center justify-between">
					<h1 className="text-3xl font-bold">Requirements</h1>
					<CreateProjectDialog onCreate={handleCreate} />
				</div>

				<div className="flex flex-row gap-4 items-stretch">
					<Card className="flex-1 pt-8">
						<CardContent>
							<p className="text-muted-foreground text-sm">All Requirements</p>
							<h3 className="text-2xl font-bold">47</h3>
						</CardContent>
					</Card>

					<Card className="flex-1 pt-8">
						<CardContent>
							<p className="text-muted-foreground text-sm">Recently Created</p>
							<h3 className="text-2xl font-bold">15</h3>
						</CardContent>
					</Card>

					<Card className="flex-1 pt-8">
						<CardContent className="flex flex-col gap-3">
							<p className="text-muted-foreground text-sm">Active Projects</p>
							<h3 className="text-2xl font-bold">9</h3>
						</CardContent>
					</Card>
				</div>

				<DataTable
					data={projects ?? []}
					isLoading={isLoadingProjects}
					onCellClick={handleCellClick}
					onUpdate={handleUpdateProject}
					onDelete={handleDelete}
					onDownload={handleDownload}
					isLoadingActions={
						isGeneratingProjectContent ||
						isLoadingDocuments ||
						isUpdatingProject
					}
					loadingActionsText={
						isGeneratingProjectContent
							? "Generating project content"
							: isLoadingDocuments
							? "Loading documents"
							: isUpdatingProject
							? "Updating project"
							: "Loading"
					}
				/>
			</div>
		</>
	);
};

export default Home;
