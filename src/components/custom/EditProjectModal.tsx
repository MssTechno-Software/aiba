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
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { useState } from "react";
import { Loader2 } from "lucide-react";
import { InlineError } from "./InlineError";

type EditProjectDialogProps = {
	project: ProjectType;
	/** Saves the project. Reject (throw) to keep the dialog open and show the error. */
	onUpdate: (project: ProjectType) => Promise<unknown> | void;
	children?: React.ReactNode;
};

const Input_ = ({
	label,
	placeholder,
	value,
	name,
	onChange,
	required,
	disabled,
	type = "text",
	min,
}: {
	type?: "text" | "date";
	min?: string;
	label: string;
	disabled?: boolean;
	placeholder: string;
	name: string;
	value?: string;
	required?: boolean;
	onChange: (value: { [key: string]: string }) => void;
}) => {
	return (
		<div className="flex flex-col gap-2">
			<Label htmlFor={name}>
				{label} {required && <span className="text-raise-gold">*</span>}
			</Label>
			<Input
				id={name}
				type={type}
				min={min}
				placeholder={placeholder}
				value={value}
				onChange={(e) => onChange({ [name]: e.target.value })}
				name={name}
				required={required}
				disabled={disabled}
			/>
		</div>
	);
};

export function EditProjectDialog({
	project,
	onUpdate,
	children,
}: EditProjectDialogProps) {
	const [values, setValues] = useState<ProjectType>(project);
	const [open, setOpen] = useState(false);
	const [isSaving, setIsSaving] = useState(false);
	const [saveError, setSaveError] = useState<unknown>(null);
	const endBeforeStart =
		!!values.startDate && !!values.endDate && values.endDate < values.startDate;

	const handleOpenChange = (next: boolean) => {
		// Keep the dialog (and the user's edits) in place while saving.
		if (isSaving) return;

		if (next) {
			setValues(project);
			setSaveError(null);
		}
		setOpen(next);
	};

	const handleSave = async () => {
		setIsSaving(true);
		setSaveError(null);

		try {
			await onUpdate({ ...project, ...values });
			setOpen(false);
		} catch (error) {
			// Stay open with the entered values so the user can retry.
			setSaveError(error);
		} finally {
			setIsSaving(false);
		}
	};

	return (
		<Dialog open={open} onOpenChange={handleOpenChange}>
			<DialogTrigger asChild>
				{children ? (
					children
				) : (
					<Button variant="ghost" className="w-full justify-start">
						Edit
					</Button>
				)}
			</DialogTrigger>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>Edit this project</DialogTitle>
					<DialogDescription>Edit the project details below</DialogDescription>
				</DialogHeader>
				<div className="grid grid-cols-2 gap-6">
					<Input_
						label="Project Name"
						placeholder="Project Name"
						value={values.projectName || ""}
						name="projectName"
						onChange={(value) => {
							setValues((prev) => ({ ...prev, ...value }));
						}}
						required
						disabled={isSaving}
					/>
					<Input_
						label="Client Name"
						placeholder="Client Name"
						value={values.clientName || ""}
						name="clientName"
						onChange={(value) => {
							setValues((prev) => ({ ...prev, ...value }));
						}}
						required
						disabled={isSaving}
					/>
					<Input_
						label="Project Manager"
						placeholder="Project Manager"
						value={values.projectManager || ""}
						name="projectManager"
						onChange={(value) => {
							setValues((prev) => ({ ...prev, ...value }));
						}}
						required
						disabled={isSaving}
					/>
					<Input_
						label="Product Owner"
						placeholder="Product Owner"
						value={values.productOwner || ""}
						name="productOwner"
						onChange={(value) => {
							setValues((prev) => ({ ...prev, ...value }));
						}}
						required
						disabled={isSaving}
					/>
					<Input_
						label="Business Analyst"
						placeholder="Business Analyst"
						value={values.businessAnalysts || ""}
						name="businessAnalysts"
						onChange={(value) => {
							setValues((prev) => ({ ...prev, ...value }));
						}}
						required
						disabled={isSaving}
					/>
					<Input_
						label="Start Date"
						placeholder="Start Date"
						type="date"
						value={values.startDate || ""}
						name="startDate"
						onChange={(value) => {
							setValues((prev) => ({ ...prev, ...value }));
						}}
						disabled={isSaving}
					/>
					<Input_
						label="End Date"
						placeholder="End Date"
						type="date"
						min={values.startDate}
						value={values.endDate || ""}
						name="endDate"
						onChange={(value) => {
							setValues((prev) => ({ ...prev, ...value }));
						}}
						disabled={isSaving}
					/>
				</div>
				{endBeforeStart && (
					<p role="alert" className="text-sm text-destructive">
						The end date can't be earlier than the start date.
					</p>
				)}
				<InlineError title="Couldn't save your changes" error={saveError} />
				<DialogFooter className="flex gap-2">
					<DialogClose asChild>
						<Button type="button" variant="outline" disabled={isSaving}>
							Cancel
						</Button>
					</DialogClose>
					<Button
						className="flex min-w-[7.5rem] items-center gap-2"
						type="button"
						onClick={handleSave}
						aria-busy={isSaving}
						disabled={
							isSaving ||
							!values.projectName?.length ||
							!values.clientName?.length ||
							!values.projectManager?.length ||
							!values.productOwner?.length ||
							!values.businessAnalysts?.length ||
							endBeforeStart
						}
					>
						{isSaving ? (
							<>
								<Loader2 className="size-4 animate-spin" />
								Updating...
							</>
						) : (
							"Update"
						)}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
