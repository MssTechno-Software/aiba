import { Trash2Icon } from "lucide-react";
import { Button } from "~/components/ui/button";
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "~/components/ui/dialog";
import { ProjectType } from "~/services";

type DeleteProjectDialogProps = {
	projects: ProjectType[];
	onDelete: (projects: ProjectType[]) => void;
};

export function DeleteProjectsDialog({
	projects,
	onDelete,
}: DeleteProjectDialogProps) {
	return (
		<Dialog>
			<DialogTrigger asChild>
				<Button variant="ghost" size="icon">
					<Trash2Icon className="h-4 w-4 text-red-500" />
				</Button>
			</DialogTrigger>
			<DialogContent className="sm:max-w-[425px]">
				<DialogHeader className="flex flex-col items-center gap-3">
					<DialogTitle className="flex flex-col items-center gap-2">
						<div className="bg-[#FEE2E2] bg-background rounded-full p-3">
							<Trash2Icon color="hsla(0, 72%, 51%, 1)" className="w-6 h-6" />
						</div>
						<span className="text-lg font-bold">Delete this project</span>
					</DialogTitle>
					<DialogDescription className="text-center max-w-sm">
						Are you sure you would like to permanently delete the selected
						projects? This action can not be undone.
					</DialogDescription>
				</DialogHeader>
				<div className="flex flex-wrap gap-2">
					{projects.map((project, index) => (
						<div className="flex items-center gap-2" key={project.projectID}>
							<p className="text-sm">
								{project.projectName}
								{index < projects.length - 1 && <span>, </span>}
							</p>
						</div>
					))}
				</div>
				<DialogFooter className="flex gap-2 items-stretch">
					<DialogClose asChild>
						<Button type="button" variant="outline" className="w-full">
							Cancel
						</Button>
					</DialogClose>
					<DialogClose asChild>
						<Button
							type="button"
							variant="destructive"
							className="w-full"
							onClick={() => onDelete(projects)}
						>
							Delete
						</Button>
					</DialogClose>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
