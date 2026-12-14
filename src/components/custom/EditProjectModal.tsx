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

type EditProjectDialogProps = {
	project: ProjectType;
	onUpdate: (project: ProjectType) => void;
	children?: React.ReactNode;
};

const Input_ = ({
	label,
	placeholder,
	value,
	name,
	onChange,
	required,
}: {
	label: string;
	placeholder: string;
	name: string;
	value?: string;
	required?: boolean;
	onChange: (value: { [key: string]: string }) => void;
}) => {
	return (
		<div className="flex flex-col gap-2">
			<Label htmlFor={name}>
				{label} {required && <span className="text-red-500">*</span>}
			</Label>
			<Input
				type="text"
				placeholder={placeholder}
				value={value}
				onChange={(e) => onChange({ [name]: e.target.value })}
				name={name}
				required={required}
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

	return (
		<Dialog>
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
					/>
				</div>
				<DialogFooter className="flex gap-2">
					<DialogClose asChild>
						<Button type="button" variant="outline">
							Cancel
						</Button>
					</DialogClose>
					<DialogClose asChild>
						<Button
							className="flex items-center gap-2"
							type="button"
							onClick={() => onUpdate({ ...project, ...values })}
							disabled={
								!values.projectName?.length ||
								!values.clientName?.length ||
								!values.projectManager?.length ||
								!values.productOwner?.length ||
								!values.businessAnalysts?.length
							}
						>
							Update
						</Button>
					</DialogClose>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
