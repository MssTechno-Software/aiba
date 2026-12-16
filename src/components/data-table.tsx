"use client";
import { compareDates, formatDate } from "~/lib/dates";

import * as React from "react";
import {
	ArrowUpDown,
	ChevronDown,
	ChevronLeftIcon,
	ChevronRightIcon,
	Dot,
	MoreVertical,
	SearchIcon,
} from "lucide-react";
import {
	ColumnDef,
	ColumnFiltersState,
	SortingState,
	VisibilityState,
	flexRender,
	getCoreRowModel,
	getFilteredRowModel,
	getPaginationRowModel,
	getSortedRowModel,
	useReactTable,
} from "@tanstack/react-table";

import { cn } from "~/lib/utils";
import { Button } from "~/components/ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "~/components/ui/table";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "~/components/ui/select";
import { DeleteProjectsDialog } from "./custom/ConfirmProjectsDeleteModal";
import { DeleteProjectDialog } from "./custom/ConfirmProjectDeleteModal";
import { EditProjectDialog } from "./custom/EditProjectModal";
import { ProjectType } from "~/services";
import { Skeleton } from "./ui/skeleton";
import { Checkbox } from "./ui/checkbox";

type HandlersType = {
	_handlers: {
		onCellClick?: (project: ProjectType) => void;
		onUpdate?: (project: ProjectType) => Promise<unknown> | void;
		onDelete?: (project: ProjectType) => void;
		onDownload?: (
			project: ProjectType,
			type: "all" | "brd" | "srs" | "estimate",
		) => void;
	};
};

export const columns: ColumnDef<ProjectType & HandlersType>[] = [
	{
		id: "select",
		header: ({ table }) => (
			<Checkbox
				checked={
					table.getIsAllPageRowsSelected() ||
					(table.getIsSomePageRowsSelected() && "indeterminate")
				}
				onCheckedChange={(value) => table.toggleAllPageRowsSelected(!!value)}
				aria-label="Select all"
			/>
		),
		cell: ({ row }) => (
			<Checkbox
				checked={row.getIsSelected()}
				onCheckedChange={(value) => row.toggleSelected(!!value)}
				aria-label="Select row"
			/>
		),
		enableSorting: false,
		enableHiding: false,
	},
	{
		accessorKey: "projectName",
		header: ({ column }) => {
			return (
				<Button
					variant="ghost"
					className="px-0 w-full justify-start"
					onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
				>
					Project Name
					<ArrowUpDown />
				</Button>
			);
		},
		cell: ({ row }) => {
			const { _handlers, ...project } = row.original;
			return (
				<p
					className="capitalize"
					onClick={() => _handlers?.onCellClick?.(project)}
				>
					{row.getValue("projectName")}
				</p>
			);
		},
	},
	{
		accessorKey: "createdBy",
		header: ({ column }) => {
			return (
				<Button
					variant="ghost"
					className="px-0 w-full justify-start"
					onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
				>
					Created By
					<ArrowUpDown />
				</Button>
			);
		},
		cell: ({ row }) => {
			const { _handlers, ...project } = row.original;

			return (
				<p
					className="capitalize"
					onClick={() => _handlers?.onCellClick?.(project)}
				>
					{row.getValue("createdBy")}
				</p>
			);
		},
	},
	{
		accessorKey: "startDate",
		sortingFn: (a, b) =>
			compareDates(a.getValue<string | null>("startDate"), b.getValue<string | null>("startDate")),
		header: ({ column }) => {
			return (
				<Button
					variant="ghost"
					className="px-0 w-full justify-start"
					onClick={() => column.toggleSorting(column.getIsSorted() === "asc")}
				>
					Start Date
					<ArrowUpDown />
				</Button>
			);
		},
		cell: ({ row }) => {
			const { _handlers, ...project } = row.original;
			// The backend has no separate creation date: StartDate is the project's
			// date, set when it is created. Projects created before the form sent it
			// have none; a missing date is shown as a dash, never as today's date.
			const formatted = formatDate(row.getValue("startDate") as string | null | undefined);

			return (
				<p
					className="font-medium text-nowrap"
					onClick={() => _handlers?.onCellClick?.(project)}
				>
					{formatted}
				</p>
			);
		},
	},
	{
		id: "results",
		header: "Results",
		cell: ({ row }) => (
			<DropdownMenu>
				<DropdownMenuTrigger asChild>
					<Button variant="outline" className="w-full justify-between">
						<span>Download</span>
						<ChevronDown />
					</Button>
				</DropdownMenuTrigger>
				<DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
					<DropdownMenuItem
						onClick={() => {
							const { _handlers, ...project } = row.original;
							row.original._handlers?.onDownload?.(project, "all");
						}}
						disabled
					>
						All Files
					</DropdownMenuItem>
					<DropdownMenuItem
						onClick={() => {
							const { _handlers, ...project } = row.original;
							row.original._handlers?.onDownload?.(project, "brd");
						}}
						className="cursor-pointer"
					>
						BRD
					</DropdownMenuItem>
					<DropdownMenuItem
						onClick={() => {
							const { _handlers, ...project } = row.original;
							row.original._handlers?.onDownload?.(project, "srs");
						}}
						className="cursor-pointer"
					>
						SRS
					</DropdownMenuItem>
					<DropdownMenuItem
						onClick={() => {
							const { _handlers, ...project } = row.original;
							row.original._handlers?.onDownload?.(project, "estimate");
						}}
						disabled
						title="Estimation isn't available on the RAISE server yet"
					>
						Estimation
					</DropdownMenuItem>
				</DropdownMenuContent>
			</DropdownMenu>
		),
	},
	{
		id: "actions",
		enableHiding: false,
		cell: ({ row }) => {
			const { _handlers, ...project } = row.original as ProjectType &
				HandlersType;

			return (
				<DropdownMenu>
					<DropdownMenuTrigger asChild>
						<Button variant="ghost" className="h-8 w-8 p-0">
							<span className="sr-only">Open menu</span>
							<MoreVertical />
						</Button>
					</DropdownMenuTrigger>
					<DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
						<EditProjectDialog
							project={project}
							onUpdate={(project) =>
								row.original._handlers?.onUpdate?.(project)
							}
						/>
						<DeleteProjectDialog
							project={project}
							onDelete={() => {
								row.original._handlers?.onDelete?.(project);
							}}
						/>
					</DropdownMenuContent>
				</DropdownMenu>
			);
		},
	},
];

type DataTableProps = {
	data: ProjectType[];
	isLoading?: boolean;
	isLoadingActions?: boolean;
	loadingActionsText?: string | null;
	onUpdate?: (project: ProjectType) => Promise<unknown> | void;
	onDelete?: (project: ProjectType) => void;
	onDownload?: (
		project: ProjectType,
		type: "all" | "brd" | "srs" | "estimate",
	) => void;
	onCellClick?: (project: ProjectType) => void;
};

export function DataTable({
	data,
	isLoading,
	isLoadingActions,
	loadingActionsText,
	onUpdate,
	onDelete,
	onDownload,
	onCellClick,
}: DataTableProps) {
	const [sorting, setSorting] = React.useState<SortingState>([]);
	const [columnFilters, setColumnFilters] = React.useState<ColumnFiltersState>(
		[],
	);
	const [columnVisibility, setColumnVisibility] =
		React.useState<VisibilityState>({});
	const [rowSelection, setRowSelection] = React.useState({});

	const dataWithHandlers = React.useMemo(() => {
		return data.map((project) => ({
			...project,
			_handlers: {
				onUpdate,
				onDelete,
				onDownload,
				onCellClick,
			},
		}));
	}, [data, onUpdate, onDelete, onDownload]);

	const table = useReactTable({
		data: dataWithHandlers,
		columns,
		onSortingChange: setSorting,
		onColumnFiltersChange: setColumnFilters,
		getCoreRowModel: getCoreRowModel(),
		getPaginationRowModel: getPaginationRowModel(),
		getSortedRowModel: getSortedRowModel(),
		getFilteredRowModel: getFilteredRowModel(),
		onColumnVisibilityChange: setColumnVisibility,
		onRowSelectionChange: setRowSelection,
		state: {
			sorting,
			columnFilters,
			columnVisibility,
			rowSelection,
		},
		initialState: {
			pagination: {
				pageSize: 50,
			},
		},
	});

	const isAllSelected = React.useMemo(
		() => table.getState().pagination.pageSize === Number.MAX_SAFE_INTEGER,
		[table.getState().pagination.pageSize],
	);

	const getPageNumbers = React.useCallback(() => {
		const currentPage = table.getState().pagination.pageIndex + 1;
		const totalPages = table.getPageCount();

		if (totalPages <= 5) {
			return Array.from({ length: totalPages }, (_, i) => i + 1);
		}

		if (currentPage <= 3) {
			return [1, 2, 3, 4, "...", totalPages];
		}

		if (currentPage >= totalPages - 2) {
			return [
				1,
				"...",
				totalPages - 3,
				totalPages - 2,
				totalPages - 1,
				totalPages,
			];
		}

		return [
			1,
			"...",
			currentPage - 1,
			currentPage,
			currentPage + 1,
			"...",
			totalPages,
		];
	}, [table.getState().pagination.pageIndex, table.getPageCount()]);

	const paginationButtons = table.getPageCount() > 1 && (
		<div className="flex items-center gap-1">
			{getPageNumbers().map((pageNum, idx) => {
				if (pageNum === "...") {
					const isStart = idx < table.getState().pagination.pageIndex + 1;
					const rangeStart = isStart
						? 2
						: table.getState().pagination.pageIndex + 3;
					const rangeEnd = isStart
						? table.getState().pagination.pageIndex - 1
						: table.getPageCount() - 1;

					return (
						<DropdownMenu key={`${pageNum}-${idx}`}>
							<DropdownMenuTrigger asChild>
								<Button variant="outline" size="sm" className="h-8 w-8 p-0">
									...
								</Button>
							</DropdownMenuTrigger>
							<DropdownMenuContent align="center">
								{Array.from(
									{ length: rangeEnd - rangeStart + 1 },
									(_, i) => i + rangeStart,
								).map((page) => (
									<DropdownMenuItem
										key={page}
										onClick={() => table.setPageIndex(page - 1)}
									>
										{page}
									</DropdownMenuItem>
								))}
							</DropdownMenuContent>
						</DropdownMenu>
					);
				}

				return (
					<Button
						key={pageNum}
						variant={
							pageNum === table.getState().pagination.pageIndex + 1
								? "default"
								: "outline"
						}
						size="sm"
						className="h-8 w-8 p-0"
						onClick={() => table.setPageIndex(Number(pageNum) - 1)}
					>
						{pageNum}
					</Button>
				);
			})}
		</div>
	);

	return (
		<div className="w-full overflow-hidden rounded-xl border bg-card shadow-soft">
			<div className="flex items-center justify-between py-4 px-4 w-full">
				<div
					className={cn([
						"h-10 rounded-md border border-input bg-background px-3 py-2 text-base ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
						"flex items-center gap-3",
						"max-w-sm",
					])}
				>
					<SearchIcon className="h-5 w-5 text-muted-foreground" />
					<input
						placeholder="Search projects..."
						value={
							(table.getColumn("projectName")?.getFilterValue() as string) ?? ""
						}
						onChange={(event) =>
							table.getColumn("projectName")?.setFilterValue(event.target.value)
						}
						className="w-full appearance-none bg-inherit active:outline-none focus-visible:outline-none"
					/>
				</div>
				{isLoadingActions && (
					<div
						className={cn(
							"flex items-center justify-center",
							!table.getFilteredSelectedRowModel().rows.length
								? "w-full"
								: "w-fit",
						)}
					>
						<p className="text-sm text-muted-foreground flex items-center gap-0.5">
							{loadingActionsText}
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
				{!table.getFilteredSelectedRowModel().rows.length && (
					<div
						className={cn([
							"h-10 rounded-md border border-input bg-background px-3 py-2 text-base ring-offset-background file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
							"flex items-center gap-3",
							"max-w-sm opacity-0 cursor-pointer select-none pointer-events-none",
						])}
					>
						<SearchIcon className="h-5 w-5 text-muted-foreground" />
						<input
							placeholder="Search projects..."
							value={
								(table.getColumn("projectName")?.getFilterValue() as string) ??
								""
							}
							onChange={(event) =>
								table
									.getColumn("projectName")
									?.setFilterValue(event.target.value)
							}
							className="w-full appearance-none bg-inherit active:outline-none focus-visible:outline-none"
						/>
					</div>
				)}
				{!!table.getFilteredSelectedRowModel().rows.length && (
					<div className="flex items-center gap-2">
						<p className="flex-1 text-sm text-muted-foreground">
							{table.getFilteredSelectedRowModel().rows.length} of{" "}
							{table.getFilteredRowModel().rows.length} row(s) selected.
						</p>
						<DeleteProjectsDialog
							projects={table.getFilteredSelectedRowModel().rows.map((row) => {
								const { _handlers, ...project } = row.original;

								return project;
							})}
							onDelete={(projects) => {
								projects.forEach((project) => {
									onDelete?.(project);
								});
							}}
						/>
					</div>
				)}
			</div>
			<div className="">
				<Table>
					<TableHeader className="bg-raise-surface/60">
						{table.getHeaderGroups().map((headerGroup) => (
							<TableRow key={headerGroup.id}>
								{headerGroup.headers.map((header) => {
									return (
										<TableHead key={header.id}>
											{header.isPlaceholder
												? null
												: flexRender(
														header.column.columnDef.header,
														header.getContext(),
												  )}
										</TableHead>
									);
								})}
							</TableRow>
						))}
					</TableHeader>
					<TableBody>
						{isLoading ? (
							<>
								<TableRow>
									<TableCell
										colSpan={columns.length}
										className="h-24 text-center"
									>
										<Skeleton className="h-8 w-full" />
									</TableCell>
								</TableRow>
								<TableRow>
									<TableCell
										colSpan={columns.length}
										className="h-24 text-center"
									>
										<Skeleton className="h-8 w-full" />
									</TableCell>
								</TableRow>
								<TableRow>
									<TableCell
										colSpan={columns.length}
										className="h-24 text-center"
									>
										<Skeleton className="h-8 w-full" />
									</TableCell>
								</TableRow>
							</>
						) : table.getRowModel().rows?.length ? (
							table.getRowModel().rows.map((row) => (
								<TableRow
									key={row.id}
									data-state={row.getIsSelected() && "selected"}
									className="cursor-pointer"
								>
									{row.getVisibleCells().map((cell) => (
										<TableCell key={cell.id}>
											{flexRender(
												cell.column.columnDef.cell,
												cell.getContext(),
											)}
										</TableCell>
									))}
								</TableRow>
							))
						) : (
							<TableRow>
								<TableCell
									colSpan={columns.length}
									className="h-24 text-center"
								>
									No projects to show.
								</TableCell>
							</TableRow>
						)}
					</TableBody>
				</Table>
			</div>
			<div className="flex flex-col gap-4 py-4 sm:flex-row sm:items-center sm:justify-between px-4">
				{isLoading ? (
					<Skeleton className="h-8 w-full" />
				) : (
					<>
						<div className="flex items-center gap-2 sm:gap-6 w-full">
							<div className="flex-1 text-sm text-muted-foreground">
								Page{" "}
								{!isAllSelected
									? `${
											table.getState().pagination.pageIndex + 1
									  } of ${table.getPageCount()}`
									: "1 of 1"}
							</div>
							<div className="flex items-center space-x-2 gap-2">
								<p className="text-sm font-medium">Per Page</p>
								<Select
									value={
										isAllSelected
											? "all"
											: `${table.getState().pagination.pageSize}`
									}
									onValueChange={(value) => {
										if (value === "all") {
											table.setPageSize(Number.MAX_SAFE_INTEGER);
										} else {
											table.setPageSize(Number(value));
										}
									}}
								>
									<SelectTrigger className="h-8 w-[70px]">
										<SelectValue
											placeholder={
												isAllSelected
													? "All"
													: table.getState().pagination.pageSize
											}
										/>
									</SelectTrigger>
									<SelectContent side="top">
										{[10, 20, 50].map((pageSize) => (
											<SelectItem key={pageSize} value={`${pageSize}`}>
												{pageSize}
											</SelectItem>
										))}
										<SelectItem value="all">All</SelectItem>
									</SelectContent>
								</Select>
							</div>
						</div>
						<div className="flex items-center gap-1 w-full justify-end">
							{!isAllSelected && table.getCanPreviousPage() && (
								<Button
									variant="outline"
									size="sm"
									onClick={() => table.previousPage()}
									disabled={!table.getCanPreviousPage()}
								>
									<ChevronLeftIcon className="h-4 w-4" />
								</Button>
							)}
							{!isAllSelected && paginationButtons}
							{!isAllSelected && table.getCanNextPage() && (
								<Button
									variant="outline"
									size="sm"
									onClick={() => table.nextPage()}
									disabled={!table.getCanNextPage()}
								>
									<ChevronRightIcon className="h-4 w-4" />
								</Button>
							)}
						</div>
					</>
				)}
			</div>
		</div>
	);
}
