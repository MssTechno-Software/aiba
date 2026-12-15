import { ArrowLeft, Edit, Loader2, Sparkles } from "lucide-react";
import { useLocation, useNavigate, useParams } from "react-router";
import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { EditProjectDialog } from "~/components/custom/EditProjectModal";
import { InlineError } from "~/components/custom/InlineError";
import { BrdSrdPanel } from "~/components/custom/BrdSrdPanel";
import { Card, CardContent, CardHeader, CardTitle } from "~/components/ui/card";
import { ScrollArea, ScrollBar } from "~/components/ui/scroll-area";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "~/components/ui/tabs";
import { Button } from "~/components/ui/button";
import { useToast } from "~/hooks/use-toast";
import { projectsServices, ProjectType } from "~/services/projects";
import {
	chatServices,
	getErrorStatus,
	INTAKE_MESSAGE_LABEL,
	requirementsServices,
} from "~/services";

const Item = ({ label, value }: { label: string; value: string }) => {
	return (
		<div>
			<p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
				{label}
			</p>
			<p className="mt-1 text-sm font-medium text-foreground">{value}</p>
		</div>
	);
};

const Project = () => {
	const { toast } = useToast();
	const queryClient = useQueryClient();

	const navigate = useNavigate();
	const { id } = useParams<{ id: string }>();

	const { state } = useLocation();
	const stateProject: ProjectType | undefined = state?.project;

	// Always confirm the project with the backend. The copy passed during
	// navigation is shown instantly; the fetched (and locally updated) copy wins.
	const {
		data: fetchedProject,
		error: getProjectError,
		refetch: refetchProject,
	} = projectsServices.useGetProjectById(id);
	const project: ProjectType | null = fetchedProject ?? stateProject ?? null;
	const hasProject = !!(stateProject || fetchedProject);

	const { mutateAsync: updateProject } = projectsServices.useUpdateProject();

	// Saved requirement messages (the backend stores each intake message in the
	// project conversation). Older projects may also hold retired interview answers,
	// which are not part of the BRD & SRD conversation.
	const {
		data: chatHistory,
		isPending: isChatPending,
		isError: isChatError,
	} = chatServices.useGetChatHistory(hasProject ? id : undefined);
	const savedIntakeMessages = useMemo(
		() =>
			(chatHistory?.conversation ?? [])
				.filter((entry) => entry.q === INTAKE_MESSAGE_LABEL && entry.a)
				.map((entry) => entry.a),
		[chatHistory],
	);

	// BRD/SRD are only ever generated from intake messages, and the backend saves
	// every intake message in the conversation. Without one there can be no
	// documents, so their links are not requested (the backend would answer 404).
	// If the conversation could not be loaded, check the links anyway.
	const linksCanExist = hasProject && (savedIntakeMessages.length > 0 || isChatError);
	const linksQuery = requirementsServices.useBrdSrdLinks(id, linksCanExist);
	const brdSrdLinks = {
		data: linksQuery.data,
		error: linksQuery.error,
		isFetching: linksQuery.isFetching,
		isPending: (hasProject && isChatPending) || (linksCanExist && linksQuery.isPending),
		refetch: linksQuery.refetch,
	};

	// User stories are requested the first time their tab is opened, not on every page load.
	const [storiesOpened, setStoriesOpened] = useState(false);

	const {
		mutateAsync: generateUserStories,
		error: generateUserStoriesError,
		isPending: isGeneratingUserStories,
	} = projectsServices.useGenerateProjectContent();
	const {
		data: userStories,
		error: userStoriesError,
		isLoading: isLoadingUserStories,
		refetch: refetchUserStories,
	} = projectsServices.useGetUserStories(id, storiesOpened);

	// The edit dialog shows "Updating..." while this runs and keeps itself open
	// (with the user's edits and the error) if it fails. On success the cached
	// project is updated in place, so the details card refreshes without a reload.
	const handleUpdateProject = async (updated: ProjectType) => {
		await updateProject(updated);
		toast({
			title: "Updated successfully",
			description: "Project details have been saved.",
		});
	};

	const handleGenerateUserStories = async () => {
		if (!id || isGeneratingUserStories) return;
		try {
			await generateUserStories(id);
			await queryClient.invalidateQueries({ queryKey: ["user-stories", id] });
			toast({ title: "User stories generated", description: "The latest user stories are shown below." });
		} catch {
			// Shown inline from the mutation state.
		}
	};

	// The project could not be loaded (e.g. deleted, or a wrong link).
	if (getProjectError && !project) {
		return (
			<div className="flex flex-col gap-8">
				<div className="flex items-center gap-2">
					<div
						className="cursor-pointer rounded-full p-1.5 bg-raise-surface text-primary ring-1 ring-raise-border hover:bg-raise-champagne/40 transition-colors duration-200"
						onClick={() => navigate("/")}
					>
						<ArrowLeft className="size-5" />
					</div>
					<h1 className="text-2xl font-semibold">Project unavailable</h1>
				</div>
				<InlineError
					className="max-w-2xl"
					title={
						getErrorStatus(getProjectError) === 404
							? "Project not found"
							: "Couldn't load this project"
					}
					error={getProjectError}
					action={
						<div className="flex gap-2">
							{getErrorStatus(getProjectError) !== 404 && (
								<Button size="sm" variant="outline" onClick={() => refetchProject()}>
									Retry
								</Button>
							)}
							<Button size="sm" onClick={() => navigate("/")}>
								Back to Requirements
							</Button>
						</div>
					}
				/>
			</div>
		);
	}

	return (
		<div className="flex flex-col gap-8">
			<div className="flex items-center gap-2">
				<div
					className="cursor-pointer rounded-full p-1.5 bg-raise-surface text-primary ring-1 ring-raise-border hover:bg-raise-champagne/40 transition-colors duration-200"
					onClick={() => navigate(-1)}
				>
					<ArrowLeft className="size-5" />
				</div>
				<h1 className="text-2xl font-semibold">New Requirement</h1>
			</div>

			<div className="flex flex-col gap-8 lg:flex-row lg:items-start">
				<Card className="min-w-0 flex-1">
					<Tabs
						defaultValue="documents"
						className="px-4 flex flex-col gap-4 pb-6"
					>
						<div className="flex flex-wrap gap-4 py-4 border-b border-border justify-between items-center">
							<p className="font-display text-lg font-semibold">{project?.projectName}</p>
							<TabsList className="bg-transparent border">
								<TabsTrigger
									value="documents"
									className="data-[state=active]:bg-raise-surface data-[state=active]:text-primary data-[state=active]:font-semibold"
								>
									Documents
								</TabsTrigger>
							</TabsList>
						</div>
						<TabsContent value="documents">
							<Tabs
								defaultValue="brd-srd"
								onValueChange={(value) => value === "stories" && setStoriesOpened(true)}
								className="flex flex-col gap-6"
							>
								<TabsList className="border w-full justify-start overflow-x-auto">
									<TabsTrigger
										className="data-[state=active]:bg-raise-surface data-[state=active]:text-primary data-[state=active]:font-semibold"
										value="stories"
									>
										User Stories
									</TabsTrigger>
									<TabsTrigger
										className="data-[state=active]:bg-raise-surface data-[state=active]:text-primary data-[state=active]:font-semibold"
										value="brd-srd"
										title="Business Requirements Document & Software Requirements Document"
									>
										BRD &amp; SRD
									</TabsTrigger>
									<TabsTrigger
										disabled
										className="data-[state=active]:bg-raise-surface data-[state=active]:text-primary data-[state=active]:font-semibold"
										value="3pe"
									>
										3 Points Estimate
									</TabsTrigger>
								</TabsList>
								<TabsContent value="stories" className="flex flex-col gap-4">
									<div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-raise-surface/30 px-4 py-3">
										<p className="text-sm text-muted-foreground">
											{isGeneratingUserStories
												? "Generating user stories. This usually takes about a minute."
												: "User stories are generated from this project's saved requirements."}
										</p>
										<Button
											size="sm"
											onClick={handleGenerateUserStories}
											disabled={isGeneratingUserStories}
											aria-busy={isGeneratingUserStories}
										>
											{isGeneratingUserStories ? (
												<Loader2 className="size-4 animate-spin" />
											) : (
												<Sparkles className="size-4" />
											)}
											{isGeneratingUserStories ? "Generating…" : "Generate user stories"}
										</Button>
									</div>
									<InlineError title="Couldn't generate user stories" error={generateUserStoriesError} />
									<ScrollArea className="w-full aspect-video">
										<div className="flex flex-col gap-4 pe-4">
											{isLoadingUserStories ? (
												<p className="text-sm text-muted-foreground">Loading user stories…</p>
											) : userStoriesError ? (
												<InlineError
													title="Couldn't load user stories"
													error={userStoriesError}
													action={
														<Button
															size="sm"
															variant="outline"
															onClick={() => refetchUserStories()}
														>
															Retry
														</Button>
													}
												/>
											) : userStories === null ? (
												<div className="rounded-xl border border-dashed bg-raise-surface/30 p-8 text-center">
													<p className="font-display font-semibold">No user stories yet</p>
													<p className="mt-1 text-sm text-muted-foreground">
														Complete the requirements intake in the BRD & SRD tab, then select Generate user stories.
													</p>
												</div>
											) : (
												userStories?.epics?.map((epic) => (
													<div
														key={epic.epic}
														className="rounded-xl border bg-card p-5 shadow-soft"
													>
														<h3 className="font-display text-base font-semibold text-primary">
															{epic.epic}
														</h3>
														<div className="mt-3 flex flex-col gap-4">
															{epic.details?.userStories?.map((story, index) => (
																<div
																	key={`${epic.epic}-${index}`}
																	className="border-l-2 border-raise-gold/70 pl-4"
																>
																	<p className="text-sm font-medium">
																		<span className="text-muted-foreground">
																			{story.userStory?.trim()}
																		</span>{" "}
																		{story.story}
																	</p>
																	{story.acceptanceCriteria?.length > 0 && (
																		<ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
																			{story.acceptanceCriteria.map((criterion, i) => (
																				<li key={i}>{criterion}</li>
																			))}
																		</ul>
																	)}
																</div>
															))}
														</div>
													</div>
												))
											)}
										</div>
										<ScrollBar />
									</ScrollArea>
								</TabsContent>
								{/* Kept mounted so the conversation survives tab switches. */}
								<TabsContent value="brd-srd" forceMount className="data-[state=inactive]:hidden">
									{id && (
										<BrdSrdPanel
											projectId={id}
											savedMessages={savedIntakeMessages}
											links={brdSrdLinks}
										/>
									)}
								</TabsContent>
								<TabsContent value="3pe">
									<div>
										<p>3 Points Estimate</p>
									</div>
								</TabsContent>
							</Tabs>
						</TabsContent>
					</Tabs>
				</Card>

				{project && (
					<Card className="w-full lg:w-1/4 lg:max-w-sm">
						<CardHeader className="flex flex-row items-center justify-between px-6 py-4 border-b border-border bg-raise-surface/40">
							<CardTitle className="text-lg">Project Details</CardTitle>
							<EditProjectDialog
								project={project}
								onUpdate={handleUpdateProject}
							>
								<Edit className="size-5 cursor-pointer text-muted-foreground transition-colors hover:text-raise-gold" />
							</EditProjectDialog>
						</CardHeader>
						<CardContent className="flex flex-col gap-6 p-6">
							<Item label="Project Name" value={project.projectName} />

							<Item label="Client Name" value={project.clientName || ""} />
							<Item
								label="Project Manager"
								value={project.projectManager || ""}
							/>
							<Item label="Product Owner" value={project.productOwner || ""} />
							<Item
								label="Business Analyst"
								value={project.businessAnalysts || ""}
							/>
						</CardContent>
					</Card>
				)}
			</div>
		</div>
	);
};

export default Project;
