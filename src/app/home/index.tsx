import { DataTable } from "~/components";
import { projectsServices, ProjectType } from "~/services";
import { Card, CardContent } from "~/components/ui/card";
import { CreateProjectDialog } from "~/components/custom/CreateProjectModal";
import { useNavigate } from "react-router";
import { useAuth } from "~/context";
import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useToast } from "~/hooks/use-toast";
import {
	brdSrdLinksKey,
	downloadDocument,
	fileNameFromLink,
	getBrdSrdLinks,
	getErrorMessage,
	type BrdSrdLinks,
} from "~/services";
import { InlineError } from "~/components/custom/InlineError";
import { Button } from "~/components/ui/button";
import { DOCUMENT_TYPES, downloadFileName } from "~/lib/document-types";

const Home = () => {
	const { toast } = useToast();
	const queryClient = useQueryClient();

	const { user } = useAuth();

	const {
		data: projects,
		isLoading: isLoadingProjects,
		error: projectsError,
		refetch: refetchProjects,
	} = projectsServices.useGetProjects();

	// Which document the toolbar indicator is preparing (BRD / SRS download).
	const [preparingDoc, setPreparingDoc] = useState<"BRD" | "SRS" | null>(null);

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
	const { mutateAsync: updateProject } = projectsServices.useUpdateProject();

	const navigate = useNavigate();

	const handleCellClick = (project: ProjectType) => {
		navigate(`/project/${project.projectID}`, {
			state: {
				project,
			},
		});
	};

	// The edit dialog shows "Updating..." while this runs and keeps itself open
	// (with the user's edits and the error) if it fails.
	const handleUpdateProject = async (project: ProjectType) => {
		await updateProject(project);
		toast({
			title: "Updated successfully",
			description: `"${project.projectName}" has been updated.`,
		});
	};

	const handleDelete = (project: ProjectType) => {
		deleteProject(project);
	};

	// Only BRD and SRS are downloadable from here; the other menu items are disabled
	// (the RAISE server has no estimation documents yet).
	const handleDownload = async (
		project: ProjectType,
		type: "all" | "brd" | "srs" | "estimate",
	) => {
		if (type === "brd" || type === "srs") await downloadBrdOrSrs(project, type);
	};

	// BRD / SRS come from the requirements intake (project page → Requirements tab).
	// GET /documentation/BRD-SRD rebuilds both Word files from the latest saved
	// (and possibly edited) content and returns their links; 404 until generated.
	// The backend calls the SRS "SRD": its link is `srdDownloadLink`.
	const downloadBrdOrSrs = async (project: ProjectType, type: "brd" | "srs") => {
		const name = DOCUMENT_TYPES[type].short as "BRD" | "SRS";
		if (preparingDoc) return;
		setPreparingDoc(name);
		try {
			// Reuse links the app already has for this project (shared with the
			// project page and updated after every save); otherwise ask the backend.
			const key = brdSrdLinksKey(project.projectID);
			let links = queryClient.getQueryData<BrdSrdLinks | null>(key);
			if (!links) {
				links = await getBrdSrdLinks(project.projectID);
				queryClient.setQueryData(key, links);
			}
			const link = type === "brd" ? links.brdDownloadLink : links.srdDownloadLink;
			await downloadDocument(link, downloadFileName(type, fileNameFromLink(link)));
			toast({
				title: "Success",
				description: `${name} document for "${project.projectName}" is downloading`,
			});
		} catch (error) {
			toast({
				title: `Couldn't download the ${name} document`,
				description: getErrorMessage(error),
				variant: "destructive",
			});
		} finally {
			setPreparingDoc(null);
		}
	};

	// The project as submitted, used for the project page after navigation.
	const createdProjectRef = useRef<ProjectType | null>(null);

	const handleCreate = (project: ProjectType) => {
		const payload = { ...project, createdBy: user?.email ?? "" };
		createdProjectRef.current = payload;
		// Errors are shown by the effect below (from the mutation state).
		createProject(payload).catch(() => undefined);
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
		if (createProjectError) {
			toast({
				title: "Couldn't create the project",
				description: getErrorMessage(createProjectError),
				variant: "destructive",
			});
		}
	}, [createProjectError]);

	useEffect(() => {
		if (deleteProjectError) {
			toast({
				title: "Couldn't delete the project",
				description: getErrorMessage(deleteProjectError),
				variant: "destructive",
			});
		}
	}, [deleteProjectError]);



	useEffect(() => {
		if (isSuccessCreateProject) {
			toast({
				title: "Success",
				description: "Project created successfully",
			});

			// Hand the project page the project exactly as it was saved, so it is
			// complete on arrival (the list in this render does not contain it yet).
			const project: ProjectType = {
				...createdProjectRef.current,
				projectID: newProject.projectID,
			} as ProjectType;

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

	return (
		<>
			<div className="flex flex-col gap-8">
				<div className="flex items-end justify-between gap-4">
					<div className="flex flex-col gap-1">
						<span className="text-xs font-semibold uppercase tracking-[0.2em] text-raise-gold">
							RAISE Workspace
						</span>
						<h1 className="text-3xl font-semibold">Requirements</h1>
					</div>
					<CreateProjectDialog onCreate={handleCreate} />
				</div>

				<div className="flex flex-row gap-4 items-stretch">
					{[
						{ label: "Total Projects", value: projects?.length },
						{
							label: "Clients",
							value: projects
								? new Set(projects.map((p) => p.clientName).filter(Boolean)).size
								: undefined,
						},
						{
							label: "Project Managers",
							value: projects
								? new Set(projects.map((p) => p.projectManager).filter(Boolean)).size
								: undefined,
						},
					].map((stat) => (
						<Card
							key={stat.label}
							className="group relative flex-1 overflow-hidden pt-6 transition-shadow duration-200 hover:shadow-elevated"
						>
							<div className="absolute inset-y-0 left-0 w-1 bg-raise-gold/80 transition-colors group-hover:bg-raise-gold" />
							<CardContent className="flex flex-col gap-2">
								<p className="text-muted-foreground text-sm font-medium">
									{stat.label}
								</p>
								<h3 className="font-display text-3xl font-semibold text-primary">
									{isLoadingProjects ? "…" : (stat.value ?? "—")}
								</h3>
							</CardContent>
						</Card>
					))}
				</div>

				{projectsError && (
					<InlineError
						title="Couldn't load projects"
						error={projectsError}
						action={
							<Button size="sm" variant="outline" onClick={() => refetchProjects()}>
								Retry
							</Button>
						}
					/>
				)}

				<DataTable
					data={projects ?? []}
					isLoading={isLoadingProjects}
					onCellClick={handleCellClick}
					onUpdate={handleUpdateProject}
					onDelete={handleDelete}
					onDownload={handleDownload}
					isLoadingActions={!!preparingDoc}
					loadingActionsText={`Preparing ${preparingDoc ?? ""} document`}
				/>
			</div>
		</>
	);
};

export default Home;
