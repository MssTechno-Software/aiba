import {
	ArrowLeft,
	BotIcon,
	CopyIcon,
	Dot,
	Download,
	Edit,
	RefreshCcw,
	SendHorizonal,
	UserIcon,
	X,
} from "lucide-react";
import { useLocation, useNavigate, useParams } from "react-router";
import { EditProjectDialog } from "~/components/custom/EditProjectModal";
import { Card, CardContent, CardHeader, CardTitle } from "~/components/ui/card";
import { ScrollArea, ScrollBar } from "~/components/ui/scroll-area";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "~/components/ui/tabs";
import { VoiceInput } from "~/components/ui/voice-input";
import { cn } from "~/lib/utils";
import { projectsServices, ProjectType } from "~/services/projects";
import { useEffect, useRef, useState, forwardRef } from "react";
import {
	HoverCard,
	HoverCardContent,
	HoverCardTrigger,
} from "~/components/ui/hover-card";
// import FileInput from "~/components/ui/file-input";
import { Button } from "~/components/ui/button";
import { useToast } from "~/hooks/use-toast";
import { chatServices, type AnswerType } from "~/services";

const Item = ({ label, value }: { label: string; value: string }) => {
	return (
		<div>
			<p className="text-sm font-medium">{label}</p>
			<p className="text-sm font-medium">{value}</p>
		</div>
	);
};

const ErrorMessage = ({
	error,
}: {
	error: string | Error | { message: string } | { error: string } | null;
}) => {
	return !error ? null : (
		<p className="text-sm text-red-500 flex items-center gap-0.5">
			{typeof error === "string"
				? error
				: error instanceof Error
				? error.message
				: "error" in error
				? error.error
				: error.message || "Something went wrong"}
		</p>
	);
};

type MessageProps = {
	content: string;
	isMe: boolean;
	downloadUrls?: {
		[key: string]: string;
	}[];
};

const Message = forwardRef<HTMLDivElement, MessageProps>(
	({ content, isMe, downloadUrls }, ref) => {
		return (
			<div ref={ref} className={cn("flex gap-3 flex-col")}>
				<div
					className={cn([
						"flex gap-6 w-full",
						isMe && "flex-row-reverse justify-start",
					])}
				>
					<div className="flex justify-center w-fit">
						{isMe ? (
							<UserIcon className="size-6" />
						) : (
							<BotIcon className="size-6" />
						)}
					</div>
					<div className="flex items-center gap-2 text-wrap">
						<p>{content}</p>
					</div>
				</div>
				{downloadUrls && downloadUrls.length > 0 && (
					<div className="flex items-center gap-4 px-11 flex-wrap">
						{downloadUrls.map(({ key, url }) => (
							<Button
								key={key}
								onClick={() => window.open(url, "_blank", "noreferrer")}
								size="sm"
							>
								<Download className="size-4" />
								{key
									.replace(/(_|-)/, " ")
									.replace(/\b\w/g, (char) => char.toUpperCase())}
							</Button>
						))}
					</div>
				)}
			</div>
		);
	},
);

Message.displayName = "Message";

const Project = () => {
	const [image, setImage] = useState<{
		dataUrl: string | ArrayBuffer | null;
		files: FileList;
	} | null>(null);
	const [text, setText] = useState("");
	const [project, setProject] = useState<ProjectType | null>(null);
	const [updatedProject, setUpdatedProject] = useState<ProjectType | null>(
		null,
	);
	const [chat, setChat] = useState<MessageProps[] | null>(null);

	const { toast } = useToast();

	const navigate = useNavigate();
	const { id } = useParams<{ id: string }>();

	const { state } = useLocation();

	const inputRef = useRef<HTMLInputElement>(null);
	const fileInputRef = useRef<HTMLInputElement>(null);
	const conversationRef = useRef<Record<string, string> | null>(null);
	const bottomRef = useRef<HTMLDivElement>(null);

	const {
		mutate: updateProject,
		isPending: isUpdatingProject,
		error: updateProjectError,
		isSuccess: isSuccessUpdateProject,
	} = projectsServices.useUpdateProject();

	const {
		data: chatHistory,
		error: getChatHistoryError,
		isLoading: isGettingChatHistory,
		// isSuccess: isSuccessGetChatHistory,
	} = chatServices.useGetChatHistory(id);
	const {
		mutate: saveChatHistory,
		// isPending: isSavingChatHistory,
		// error: saveChatHistoryError,
		// isSuccess: isSuccessSaveChatHistory,
	} = chatServices.useSaveChatHistory();
	const {
		mutateAsync: startChat,
		error: getQuestionError,
		isPending: isGettingQuestion,
		// isSuccess: isSuccessGetQuestion,
	} = chatServices.useStartChat();
	const {
		mutateAsync: submitAnswer,
		error: submitAnswerError,
		isPending: isSubmittingAnswer,
		// isSuccess: isSuccessSubmitAnswer,
	} = chatServices.useSendMessage();
	const {
		mutateAsync: resetChat,
		error: resetChatError,
		isPending: isResettingChat,
		isSuccess: isSuccessResetChat,
	} = chatServices.useResetChat();
	const {
		mutateAsync: generateProjectContent,
		error: generateProjectContentError,
		isPending: isGeneratingProjectContent,
		// isSuccess: isSuccessGenerateProjectContent,
	} = projectsServices.useGenerateProjectContent();
	const {
		mutateAsync: getProjectDocuments,
		error: getProjectDocumentsError,
		isPending: isGettingProjectDocuments,
		// isSuccess: isSuccessGetProjectDocuments,
	} = projectsServices.useGetProjectDocuments();

	const handleUpdateProject = (updatedProject: ProjectType) => {
		setUpdatedProject(updatedProject);
		updateProject(updatedProject);
	};

	const handleTranscript = (text: string, isFinal: boolean) => {
		if (inputRef.current) {
			if (isFinal) {
				setText(text);
			}

			inputRef.current.value = text;
		}
	};

	const handleVoiceStart = () => {
		console.log("voice start");
		handleImageRemove();
		setText("");
	};

	const handleVoiceStop = () => {
		console.log("voice stop");
	};

	const handleVoiceError = (error: string) => {
		console.error("voice error", error);
	};

	// const handleImageSelect = (file: {
	// 	dataUrl: string | ArrayBuffer;
	// 	files: FileList;
	// }) => {
	// 	setImage(file);
	// };

	const handleImageRemove = () => {
		setImage(null);
		if (fileInputRef.current) {
			fileInputRef.current.value = "";
		}
	};

	const setAnswer = (data: AnswerType) => {
		if ("followUp" in data) {
			setChat((prev) => [
				...(prev || []),
				{ content: `Follow up: ${data.followUpQuestion}`, isMe: false },
			]);
		} else if ("message" in data && !data.question) {
			setChat((prev) => [
				...(prev || []),
				{ content: data.message, isMe: false },
			]);

			generateProjectContent(id!).then(() => {
				getProjectDocuments(id!).then((res) => {
					setChat((prev) => [
						...(prev || []),
						{
							content: "Here are the documents for your project",
							downloadUrls: [{ key: "download", url: res.downloadableUrl }],
							isMe: false,
						},
					]);
				});
			});
		} else if ("question" in data) {
			setChat((prev) => [
				...(prev || []),
				{ content: data.question, isMe: false },
			]);
		}
	};

	const handleSend = async () => {
		const answer = text?.trim();

		if (answer.length && chat?.at(-1)?.content?.length) {
			setText("");

			if (inputRef.current) {
				inputRef.current.value = "";
			}

			setChat((prev) => [...(prev || []), { content: answer, isMe: true }]);

			const data = await submitAnswer({
				User_message: answer,
				projectId: id!,
			});

			setAnswer({
				question: data.response,
			});

			conversationRef.current = {
				...(conversationRef.current || {}),
				[chat.at(-1)!.content]: answer,
			};
		}
	};

	const handleSkipAnswer = async () => {
		const answer = "skip";

		if (chat?.at(-1)?.content?.length) {
			setChat((prev) => [...(prev || []), { content: answer, isMe: true }]);

			const data = await submitAnswer({
				User_message: answer,
				projectId: id!,
			});

			setAnswer({
				question: data.response,
			});

			conversationRef.current = {
				...(conversationRef.current || {}),
				[chat.at(-1)!.content]: answer,
			};
		}
	};

	const handleResetChat = async () => {
		if (!id) return;

		await resetChat(id!);

		setChat(null);
		conversationRef.current = null;
		setText("");
		if (inputRef.current) {
			inputRef.current.value = "";
		}

		load();
	};

	const handleCopyErrorClick = () => {};

	const load = async () => {
		if (chatHistory && id) {
			const question = await startChat(id);

			let previousChatHistory =
				chatHistory?.conversationHistory?.[0]?.conversation
					?.split?.("\n")
					?.map?.((item) => {
						const [user, content] = item?.split?.(": ") || [];

						return {
							content,
							isMe: user.toLowerCase() === "user",
						};
					})
					?.filter?.((item) => item.content) || [];

			// Transform the chat history array into question-answer pairs
			const conversationObj =
				previousChatHistory?.reduce?.((acc, curr, index, arr) => {
					if (!curr.isMe && index + 1 < arr.length && arr[index + 1].isMe) {
						acc[curr.content] = arr[index + 1].content;
					}

					return acc;
				}, {} as Record<string, string>) || {};

			if (question.response) {
				const chat = [...(previousChatHistory || [])];

				setChat(chat);

				setAnswer({
					question: question.response,
				});

				conversationRef.current = {
					...conversationObj,
					...(conversationRef.current || {}),
				};

				return;
			}

			setChat([...(previousChatHistory || [])]);

			setAnswer({
				question: question.response,
			});

			conversationRef.current = {
				...conversationObj,
				...(conversationRef.current || {}),
			};
		}
	};

	// Load project
	useEffect(() => {
		if (state.project) {
			setProject(state.project);
		}
	}, [state.project]);

	// Load chat history and get first question
	useEffect(() => {
		if (chatHistory) {
			load();
		}
	}, [chatHistory]);

	// Notify user about project update status
	useEffect(() => {
		if (isUpdatingProject) {
			setProject(updatedProject);

			toast({
				title: "Updating Project",
				description: "Please wait while we update your project",
			});

			return;
		}

		if (updateProjectError) {
			setProject(state.project);

			toast({
				title: "Error",
				description: "Failed to update project",
				variant: "destructive",
			});

			return;
		}

		if (isSuccessUpdateProject) {
			toast({
				title: "Success",
				description: "Project updated successfully",
			});

			return;
		}
	}, [
		isUpdatingProject,
		updateProjectError,
		isSuccessUpdateProject,
		state.project,
	]);

	// Notify user about chat reset status
	useEffect(() => {
		if (isResettingChat) {
			toast({
				title: "Resetting Chat",
				description: "Please wait while we reset your chat",
			});

			return;
		}

		if (resetChatError) {
			toast({
				title: "Error",
				description: "Failed to reset chat",
				variant: "destructive",
			});

			return;
		}

		if (isSuccessResetChat) {
			toast({
				title: "Success",
				description: "Chat reset successfully",
			});
		}
	}, [isResettingChat, resetChatError, isSuccessResetChat]);

	// Save chat history on unmount and when conversation changes
	useEffect(() => {
		return () => {
			if (conversationRef.current) {
				saveChatHistory({
					projectId: id,
					conversation: conversationRef.current,
				});
			}
		};
	}, []);

	// Scroll to bottom of chat
	useEffect(() => {
		if (bottomRef.current) {
			bottomRef.current.scrollIntoView({ behavior: "smooth" });
		}
	}, [chat]);

	return (
		<div className="flex flex-col gap-8">
			<div className="flex items-center gap-2">
				<div
					className="cursor-pointer rounded-full p-1.5 bg-[#F3E5F5] hover:bg-[#E1BEE7] transition-colors duration-300"
					onClick={() => navigate(-1)}
				>
					<ArrowLeft className="size-5" color="#AB47BC" />
				</div>
				<h1 className="text-2xl font-bold">New Requirement</h1>
			</div>

			<div className="flex gap-8 items-start">
				<Card className="flex-1">
					<Tabs
						defaultValue="documents"
						className="px-4 flex flex-col gap-4 pb-6"
					>
						<div className="flex flex-row gap-4 py-4 border-b border-[#E0E0E0] justify-between items-center">
							<div className="flex items-center gap-2">
								<p className="text-lg font-semibold">{project?.projectName}</p>
								<Button
									variant="ghost"
									size="sm"
									onClick={handleResetChat}
									disabled={isResettingChat}
									title="Reset Chat Session"
								>
									<RefreshCcw className="size-4" />
									Reset
								</Button>
							</div>
							<TabsList className="bg-transparent border">
								<TabsTrigger
									value="documents"
									className="data-[state=active]:bg-[#F3E5F5] data-[state=active]:text-[#8E24AA]"
								>
									Documents
								</TabsTrigger>
								<TabsTrigger
									disabled
									value="diagrams"
									className="data-[state=active]:bg-[#F3E5F5] data-[state=active]:text-[#8E24AA]"
								>
									Diagrams
								</TabsTrigger>
							</TabsList>
						</div>
						<TabsContent value="documents">
							<Tabs defaultValue="entry" className="flex flex-col gap-6">
								<TabsList className="border w-full justify-start">
									<TabsTrigger
										className="data-[state=active]:bg-[#F3E5F5] data-[state=active]:text-[#8E24AA]"
										value="entry"
									>
										Entry
									</TabsTrigger>
									<TabsTrigger
										disabled
										className="data-[state=active]:bg-[#F3E5F5] data-[state=active]:text-[#8E24AA]"
										value="wbs"
									>
										WBS
									</TabsTrigger>
									<TabsTrigger
										disabled
										className="data-[state=active]:bg-[#F3E5F5] data-[state=active]:text-[#8E24AA]"
										value="srs"
									>
										SRS
									</TabsTrigger>
									<TabsTrigger
										disabled
										className="data-[state=active]:bg-[#F3E5F5] data-[state=active]:text-[#8E24AA]"
										value="3pe"
									>
										3 Points Estimate
									</TabsTrigger>
								</TabsList>
								<TabsContent
									value="entry"
									className="w-full flex flex-col gap-6"
								>
									<ScrollArea className="w-full aspect-video">
										<div className="flex flex-col gap-4 w-full pe-4">
											{chat?.map((item, index) => (
												<Message
													key={`message-${index}`}
													content={item.content}
													isMe={item.isMe}
													downloadUrls={item.downloadUrls}
												/>
											))}
											<div ref={bottomRef} className="h-0 w-full" />
											{(isGettingQuestion ||
												isGettingChatHistory ||
												isSubmittingAnswer ||
												isGeneratingProjectContent ||
												isGettingProjectDocuments) && (
												<div className="flex items-center justify-center w-full">
													<p className="text-sm text-muted-foreground flex items-center gap-0.5">
														{isGettingQuestion
															? "AI BA is thinking"
															: isGettingChatHistory
															? "Loading previous chat history"
															: isSubmittingAnswer
															? "AI BA is thinking"
															: isGeneratingProjectContent
															? "Generating project content"
															: isGettingProjectDocuments
															? "Getting project documents download links"
															: null}
														<span className="inline-flex w-5">
															<span className="animate-bounce delay-0">
																<Dot className="size-5" />
															</span>
															<span className="animate-bounce delay-100">
																<Dot className="size-5" />
															</span>
															<span className="animate-bounce delay-200">
																<Dot className="size-5" />
															</span>
														</span>
													</p>
												</div>
											)}
											{(getChatHistoryError ||
												getQuestionError ||
												submitAnswerError ||
												generateProjectContentError ||
												getProjectDocumentsError) && (
												<div className="flex items-center justify-center w-full gap-2 flex-wrap">
													<ErrorMessage error={getChatHistoryError} />
													<ErrorMessage error={getQuestionError} />
													<ErrorMessage error={submitAnswerError} />
													<ErrorMessage error={generateProjectContentError} />
													<ErrorMessage error={getProjectDocumentsError} />
													<Button
														onClick={handleCopyErrorClick}
														variant="ghost"
														size="sm"
														className="gap-2"
													>
														<CopyIcon className="size-4" />
														Copy error and send to Dev
													</Button>
												</div>
											)}
										</div>
										<ScrollBar />
									</ScrollArea>
									<div className="flex items-center gap-2 h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-base ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 md:text-sm">
										<div className="flex items-center gap-1">
											<VoiceInput
												onTranscript={handleTranscript}
												onStart={handleVoiceStart}
												onStop={handleVoiceStop}
												onError={handleVoiceError}
											/>
											{/* <FileInput onFileSelect={handleImageSelect} /> */}
										</div>
										{image?.files ? (
											<HoverCard>
												<HoverCardContent
													side="top"
													className="p-0 relative overflow-hidden rounded w-fit"
												>
													<div className="absolute w-full h-full bg-gradient-to-br from-black/70 to-transparent" />
													<X
														className="size-5 cursor-pointer text-white absolute top-2 right-2"
														onClick={handleImageRemove}
													/>
													<img
														className="rounded max-h-60 min-h-32"
														src={image.dataUrl as string}
														alt="image"
													/>
												</HoverCardContent>
												<HoverCardTrigger className="flex items-center justify-between gap-2 w-full">
													<p className="text-sm text-muted-foreground w-full truncate">
														{image.files[0].name}
													</p>
													<X
														className="size-5 cursor-pointer text-muted-foreground"
														onClick={handleImageRemove}
													/>
												</HoverCardTrigger>
											</HoverCard>
										) : (
											<input
												ref={inputRef}
												onKeyUp={(e) => {
													if (e.key === "Enter" && text.length) {
														handleSend();
													}
												}}
												disabled={false}
												onChange={(e) => setText(e.target.value)}
												type="text"
												placeholder="Type your answer here..."
												className="w-full bg-transparent focus:outline-none active:outline-none focus-visible:outline-none"
											/>
										)}

										<div className="flex items-center gap-3.5">
											<Button
												onClick={handleSend}
												disabled={
													(!text.length && !image?.files.length) ||
													isSubmittingAnswer ||
													isGettingQuestion ||
													isGettingChatHistory ||
													isGeneratingProjectContent ||
													isGettingProjectDocuments
												}
												variant="ghost"
												className="w-fit h-fit px-0 py-0"
											>
												<SendHorizonal className="size-5" />
											</Button>
											<Button
												disabled={
													isSubmittingAnswer ||
													isGettingQuestion ||
													isGettingChatHistory ||
													isGeneratingProjectContent ||
													isGettingProjectDocuments
												}
												onClick={handleSkipAnswer}
												variant="ghost"
												className="w-fit h-fit px-0 py-0"
											>
												Skip
											</Button>
										</div>
									</div>
								</TabsContent>
								<TabsContent value="wbs">
									<div>
										<p>WBS</p>
									</div>
								</TabsContent>
								<TabsContent value="srs">
									<div>
										<p>SRS</p>
									</div>
								</TabsContent>
								<TabsContent value="3pe">
									<div>
										<p>3 Points Estimate</p>
									</div>
								</TabsContent>
							</Tabs>
						</TabsContent>
						<TabsContent value="diagrams">
							<div>
								<p>Diagrams</p>
							</div>
						</TabsContent>
					</Tabs>
				</Card>

				{project && (
					<Card className="max-w-sm w-1/4">
						<CardHeader className="flex flex-row justify-between px-6 py-4 border-b border-[#E0E0E0]">
							<CardTitle className="text-lg">Project Details</CardTitle>
							<EditProjectDialog
								project={project}
								onUpdate={handleUpdateProject}
							>
								<Edit className="size-6 cursor-pointer" color="#A3A3A3" />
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
