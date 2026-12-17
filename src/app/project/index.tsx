import { ArrowLeft, Edit, Loader2, Sparkles } from "lucide-react";
import { useLocation, useNavigate, useParams, useSearchParams } from "react-router";
import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { EditProjectDialog } from "~/components/custom/EditProjectModal";
import { InlineError } from "~/components/custom/InlineError";
import { BrdSrdPanel } from "~/components/custom/BrdSrdPanel";
import { DocumentPanel } from "~/components/documents/DocumentPanel";
import { DOCUMENT_TYPES, DOC_KEYS, type DocKey } from "~/lib/document-types";
import { formatDate } from "~/lib/dates";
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

type ProjectTab = "requirements" | DocKey | "stories";
const PROJECT_TABS: ProjectTab[] = ["requirements", ...DOC_KEYS, "stories"];
const isProjectTab = (value: string | null): value is ProjectTab =>
	!!value && (PROJECT_TABS as string[]).includes(value);

const tabTriggerClass =
	"relative rounded-md px-3.5 py-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground data-[state=active]:bg-raise-surface data-[state=active]:font-semibold data-[state=active]:text-primary data-[state=active]:shadow-none data-[state=active]:after:absolute data-[state=active]:after:inset-x-3 data-[state=active]:after:-bottom-[5px] data-[state=active]:after:h-0.5 data-[state=active]:after:rounded-full data-[state=active]:after:bg-raise-gold";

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
	// which are not part of the BRD & SRS conversation.
	const {
		data: chatHistory,
		isPending: isChatPending,
		isError: isChatError,
	} = chatServices.useGetChatHistory(hasProject ? id : undefined);

	// The intake accepts messages only once the project is confirmed and its saved
	// conversation has loaded (or failed to load, which the panel tolerates).
	// Before this, a first message could reach the backend while the page was
	// still initialising, and its result was later overwritten.
	const isIntakeReady = !!fetchedProject && (!isChatPending || isChatError);
	const savedIntakeMessages = useMemo(
		() =>
			(chatHistory?.conversation ?? [])
				.filter((entry) => entry.q === INTAKE_MESSAGE_LABEL && entry.a)
				.map((entry) => entry.a),
		[chatHistory],
	);

	// BRD/SRS are only ever generated from intake messages, and the backend saves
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

	// The open tab lives in the URL (?tab=brd), so the editor can return to it and
	// a refresh keeps it. Without one, a project that already has documents opens
	// on its BRD and a new project on the requirements intake.
	const [searchParams, setSearchParams] = useSearchParams();
	const tabParam = searchParams.get("tab");
	const hasDocuments = !!brdSrdLinks.data;
	const documentsKnown = !brdSrdLinks.isPending;
	const activeTab: ProjectTab = isProjectTab(tabParam)
		? tabParam
		: hasDocuments
			? "brd"
			: "requirements";
	const isDocumentTab = (DOC_KEYS as string[]).includes(activeTab);
	const selectTab = (tab: ProjectTab) => {
		setSearchParams(
			(params) => {
				params.set("tab", tab);
				return params;
			},
			{ replace: true },
		);
	};
	// Fix the default once it is known, so it does not switch while the user works.
	useEffect(() => {
		if (!isProjectTab(tabParam) && documentsKnown) selectTab(hasDocuments ? "brd" : "requirements");
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [tabParam, documentsKnown, hasDocuments]);

	// Documents load the first time their tab is opened, then stay cached.
	const [openedTabs, setOpenedTabs] = useState<Set<ProjectTab>>(() => new Set([activeTab]));
	useEffect(() => {
		setOpenedTabs((opened) => (opened.has(activeTab) ? opened : new Set(opened).add(activeTab)));
	}, [activeTab]);
	const storiesOpened = openedTabs.has("stories");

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
								value={activeTab}
								onValueChange={(value) => selectTab(value as ProjectTab)}
								className="flex flex-col gap-6"
							>
								<TabsList
									aria-label="Project documents"
									className="h-auto w-full justify-start gap-1 overflow-x-auto rounded-lg border bg-card p-1"
								>
									<TabsTrigger value="requirements" className={tabTriggerClass} title="Requirements intake: generates the BRD and SRS">
										Requirements
									</TabsTrigger>
									<span aria-hidden className="mx-1 h-5 w-px shrink-0 bg-border" />
									{DOC_KEYS.map((docKey) => (
										<TabsTrigger
											key={docKey}
											value={docKey}
											className={`${tabTriggerClass} uppercase tracking-wide`}
											title={DOCUMENT_TYPES[docKey].title}
										>
											{DOCUMENT_TYPES[docKey].short}
										</TabsTrigger>
									))}
									<span aria-hidden className="mx-1 h-5 w-px shrink-0 bg-border" />
									<TabsTrigger value="stories" className={tabTriggerClass}>
										User Stories
									</TabsTrigger>
								</TabsList>

								{/* Kept mounted so the conversation survives tab switches. */}
								<TabsContent value="requirements" forceMount className="mt-0 data-[state=inactive]:hidden">
									{id && (
										<BrdSrdPanel
											// A new conversation per project: nothing carries over when switching projects.
											key={id}
											projectId={id}
											savedMessages={savedIntakeMessages}
											links={brdSrdLinks}
											ready={isIntakeReady}
											onOpenDocument={(docKey) => selectTab(docKey)}
										/>
									)}
								</TabsContent>

								{DOC_KEYS.map((docKey) => (
									<TabsContent key={docKey} value={docKey} className="mt-0">
										{id && (
											<DocumentPanel
												projectId={id}
												projectName={project?.projectName}
												docKey={docKey}
												active={openedTabs.has(docKey)}
												onGoToIntake={() => selectTab("requirements")}
											/>
										)}
									</TabsContent>
								))}

								<TabsContent value="stories" className="mt-0 flex flex-col gap-4">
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
														Complete the requirements intake in the Requirements tab, then select Generate user stories.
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
							</Tabs>
						</TabsContent>
					</Tabs>
				</Card>

				{/* Document tabs use the full width for the pages; the details stay on the other tabs. */}
				{project && !isDocumentTab && (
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
							<div className="grid grid-cols-2 gap-4">
								<Item label="Start Date" value={formatDate(project.startDate)} />
								<Item label="End Date" value={formatDate(project.endDate)} />
							</div>
							{project.createdBy && <Item label="Created By" value={project.createdBy} />}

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
