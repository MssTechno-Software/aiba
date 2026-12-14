import { type ReactNode } from "react";

import { AppSidebar } from "~/components/app-sidebar";
// import {
// 	Breadcrumb,
// 	BreadcrumbItem,
// 	BreadcrumbLink,
// 	BreadcrumbList,
// 	BreadcrumbPage,
// 	BreadcrumbSeparator,
// 	} from "~/components/ui/breadcrumb";
// 	import { Separator } from "~/components/ui/separator";
import {
	SidebarInset,
	SidebarProvider,
	// SidebarTrigger,
} from "~/components/ui/sidebar";

interface DashboardProps {
	children: ReactNode;
	header?: ReactNode;
}

export default function Dashboard({ children, header }: DashboardProps) {
	return (
		<SidebarProvider
			style={
				{
					"--sidebar-width": "15rem",
				} as React.CSSProperties
			}
		>
			<AppSidebar variant="sidebar" />
			<SidebarInset className="px-8 pt-8 pb-12">
				{header && (
					<header className="flex h-16 shrink-0 items-center gap-2 px-4">
						{header}
						{/* <SidebarTrigger className="-ml-1" />
						<Separator orientation="vertical" className="mr-2 h-4" />
						<Breadcrumb>
							<BreadcrumbList>
								<BreadcrumbItem className="hidden md:block">
									<BreadcrumbLink href="#">
										Building Your Application
									</BreadcrumbLink>
								</BreadcrumbItem>
								<BreadcrumbSeparator className="hidden md:block" />
								<BreadcrumbItem>
									<BreadcrumbPage>Data Fetching</BreadcrumbPage>
								</BreadcrumbItem>
							</BreadcrumbList>
						</Breadcrumb> */}
					</header>
				)}
				{children}
			</SidebarInset>
		</SidebarProvider>
	);
}
