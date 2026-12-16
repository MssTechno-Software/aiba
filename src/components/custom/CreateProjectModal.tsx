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
import { todayIsoDate } from "~/lib/dates";
import { Plus } from "lucide-react";

type CreateProjectDialogProps = {
	onCreate: (project: ProjectType) => void;
};

const Input_ = ({
	label,
	placeholder,
	value,
	name,
	onChange,
	required,
	type = "text",
	min,
}: {
	type?: "text" | "date";
	min?: string;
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
			/>
		</div>
	);
};

// A new project starts today unless the user picks another start date. The
// date is sent to the backend (StartDate), which stores and returns it.
const initialValues = () => ({ startDate: todayIsoDate() }) as ProjectType;

export function CreateProjectDialog({ onCreate }: CreateProjectDialogProps) {
	const [values, setValues] = useState<ProjectType>(initialValues);
	const endBeforeStart =
		!!values.startDate && !!values.endDate && values.endDate < values.startDate;

	return (
		<Dialog
			onOpenChange={(open) => {
				// Start every new project from a clean form.
				if (open) setValues(initialValues());
			}}
		>
			<DialogTrigger asChild>
				<Button>
					<Plus className="size-4" />
					Add Project
				</Button>
			</DialogTrigger>
			<DialogContent>
				<DialogHeader>
					<DialogTitle>Create a new project</DialogTitle>
					<DialogDescription>
						Create a new project by filling in the details below
					</DialogDescription>
				</DialogHeader>
				<div className="grid grid-cols-2 gap-6">
					<Input_
						label="Project Name"
						placeholder="Project Name"
						value={values?.projectName || ""}
						name="projectName"
						onChange={(value) => {
							setValues((prev) => ({ ...prev, ...value }));
						}}
						required
					/>
					<Input_
						label="Client Name"
						placeholder="Client Name"
						value={values?.clientName || ""}
						name="clientName"
						onChange={(value) => {
							setValues((prev) => ({ ...prev, ...value }));
						}}
						required
					/>
					<Input_
						label="Project Manager"
						placeholder="Project Manager"
						value={values?.projectManager || ""}
						name="projectManager"
						onChange={(value) => {
							setValues((prev) => ({ ...prev, ...value }));
						}}
						required
					/>
					<Input_
						label="Product Owner"
						placeholder="Product Owner"
						value={values?.productOwner || ""}
						name="productOwner"
						onChange={(value) => {
							setValues((prev) => ({ ...prev, ...value }));
						}}
						required
					/>
					<Input_
						label="Business Analyst"
						placeholder="Business Analyst"
						value={values?.businessAnalysts || ""}
						name="businessAnalysts"
						onChange={(value) => {
							setValues((prev) => ({ ...prev, ...value }));
						}}
						required
					/>
					<Input_
						label="Start Date"
						placeholder="Start Date"
						type="date"
						value={values?.startDate || ""}
						name="startDate"
						onChange={(value) => {
							setValues((prev) => ({ ...prev, ...value }));
						}}
						required
					/>
					<Input_
						label="End Date"
						placeholder="End Date"
						type="date"
						min={values?.startDate}
						value={values?.endDate || ""}
						name="endDate"
						onChange={(value) => {
							setValues((prev) => ({ ...prev, ...value }));
						}}
					/>
				</div>
				{endBeforeStart && (
					<p role="alert" className="text-sm text-destructive">
						The end date can't be earlier than the start date.
					</p>
				)}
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
							onClick={() => onCreate(values)}
							disabled={
								!values?.projectName?.length ||
								!values?.clientName?.length ||
								!values?.projectManager?.length ||
								!values?.productOwner?.length ||
								!values?.businessAnalysts?.length ||
								!values?.startDate ||
								endBeforeStart
							}
						>
							<svg
								width="18"
								height="18"
								viewBox="0 0 18 18"
								fill="none"
								xmlns="http://www.w3.org/2000/svg"
							>
								<g clipPath="url(#clip0_4704_1108)">
									<path
										d="M14.382 1.62373C14.3407 1.42028 14.2303 1.23737 14.0696 1.10599C13.9088 0.974604 13.7076 0.902832 13.5 0.902832C13.2924 0.902832 13.0912 0.974604 12.9304 1.10599C12.7697 1.23737 12.6593 1.42028 12.618 1.62373L12.402 2.69653C12.3673 2.8708 12.2817 3.03088 12.1562 3.15661C12.0306 3.28234 11.8706 3.36808 11.6964 3.40303L10.6236 3.61723C10.4192 3.65766 10.2351 3.76778 10.1028 3.9288C9.97053 4.08981 9.89821 4.29174 9.89821 4.50013C9.89821 4.70852 9.97053 4.91046 10.1028 5.07147C10.2351 5.23249 10.4192 5.3426 10.6236 5.38303L11.6964 5.59723C11.8708 5.63203 12.031 5.7177 12.1567 5.84344C12.2824 5.96918 12.3681 6.12935 12.4029 6.30373L12.6171 7.37653C12.6575 7.58096 12.7677 7.76503 12.9287 7.89732C13.0897 8.02961 13.2916 8.10193 13.5 8.10193C13.7084 8.10193 13.9103 8.02961 14.0713 7.89732C14.2324 7.76503 14.3425 7.58096 14.3829 7.37653L14.5971 6.30373C14.6319 6.12935 14.7176 5.96918 14.8433 5.84344C14.9691 5.7177 15.1292 5.63203 15.3036 5.59723L16.3764 5.38303C16.5808 5.3426 16.7649 5.23249 16.8972 5.07147C17.0295 4.91046 17.1018 4.70852 17.1018 4.50013C17.1018 4.29174 17.0295 4.08981 16.8972 3.9288C16.7649 3.76778 16.5808 3.65766 16.3764 3.61723L15.3036 3.40303C15.1292 3.36824 14.9691 3.28257 14.8433 3.15683C14.7176 3.03109 14.6319 2.87092 14.5971 2.69653L14.3829 1.62373H14.382ZM6.2541 5.11573C6.1945 4.93633 6.07992 4.78024 5.92661 4.66963C5.7733 4.55901 5.58905 4.49948 5.4 4.49948C5.21096 4.49948 5.02671 4.55901 4.8734 4.66963C4.72009 4.78024 4.60551 4.93633 4.5459 5.11573L3.9312 6.96163C3.88704 7.09433 3.81255 7.2149 3.71366 7.31379C3.61477 7.41268 3.4942 7.48717 3.3615 7.53133L1.5156 8.14603C1.3362 8.20564 1.18011 8.32022 1.0695 8.47353C0.958884 8.62684 0.899353 8.81109 0.899353 9.00013C0.899353 9.18918 0.958884 9.37343 1.0695 9.52674C1.18011 9.68005 1.3362 9.79463 1.5156 9.85423L3.3615 10.4698C3.4941 10.5139 3.61461 10.5883 3.7135 10.687C3.81238 10.7857 3.88692 10.9061 3.9312 11.0386L4.5459 12.8845C4.60551 13.0639 4.72009 13.22 4.8734 13.3306C5.02671 13.4413 5.21096 13.5008 5.4 13.5008C5.58905 13.5008 5.7733 13.4413 5.92661 13.3306C6.07992 13.22 6.1945 13.0639 6.2541 12.8845L6.8688 11.0386C6.91297 10.9059 6.98746 10.7854 7.08635 10.6865C7.18524 10.5876 7.30581 10.5131 7.4385 10.4689L9.2844 9.85423C9.46381 9.79463 9.61989 9.68005 9.73051 9.52674C9.84113 9.37343 9.90066 9.18918 9.90066 9.00013C9.90066 8.81109 9.84113 8.62684 9.73051 8.47353C9.61989 8.32022 9.46381 8.20564 9.2844 8.14603L7.4385 7.53133C7.30581 7.48717 7.18524 7.41268 7.08635 7.31379C6.98746 7.2149 6.91297 7.09433 6.8688 6.96163L6.2541 5.11573ZM12.5541 12.3157C12.4945 12.1363 12.3799 11.9802 12.2266 11.8696C12.0733 11.759 11.8891 11.6995 11.7 11.6995C11.511 11.6995 11.3267 11.759 11.1734 11.8696C11.0201 11.9802 10.9055 12.1363 10.8459 12.3157L10.6803 12.8116C10.6362 12.9442 10.5619 13.0647 10.4632 13.1636C10.3644 13.2625 10.244 13.337 10.1115 13.3813L9.6156 13.546C9.4362 13.6056 9.28011 13.7202 9.1695 13.8735C9.05888 14.0268 8.99935 14.2111 8.99935 14.4001C8.99935 14.5892 9.05888 14.7734 9.1695 14.9267C9.28011 15.08 9.4362 15.1946 9.6156 15.2542L10.1115 15.4189C10.2442 15.4631 10.3648 15.5376 10.4637 15.6365C10.5626 15.7354 10.637 15.8559 10.6812 15.9886L10.8459 16.4845C10.9055 16.6639 11.0201 16.82 11.1734 16.9306C11.3267 17.0413 11.511 17.1008 11.7 17.1008C11.8891 17.1008 12.0733 17.0413 12.2266 16.9306C12.3799 16.82 12.4945 16.6639 12.5541 16.4845L12.7197 15.9886C12.7638 15.856 12.8381 15.7355 12.9369 15.6366C13.0356 15.5378 13.156 15.4632 13.2885 15.4189L13.7844 15.2542C13.9638 15.1946 14.1199 15.08 14.2305 14.9267C14.3411 14.7734 14.4007 14.5892 14.4007 14.4001C14.4007 14.2111 14.3411 14.0268 14.2305 13.8735C14.1199 13.7202 13.9638 13.6056 13.7844 13.546L13.2885 13.3804C13.1559 13.3364 13.0354 13.262 12.9365 13.1633C12.8376 13.0646 12.7631 12.9442 12.7188 12.8116L12.5541 12.3157Z"
										fill="currentColor"
									/>
								</g>
								<defs>
									<clipPath id="clip0_4704_1108">
										<rect width="18" height="18" fill="white" />
									</clipPath>
								</defs>
							</svg>
							Generate
						</Button>
					</DialogClose>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
