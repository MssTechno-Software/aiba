import { type ReactNode } from "react";

import { AppMobileHeader, AppSidebar } from "~/components/app-sidebar";
import { SidebarInset, SidebarProvider } from "~/components/ui/sidebar";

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
					"--sidebar-width-icon": "3.5rem",
				} as React.CSSProperties
			}
		>
			<AppSidebar variant="sidebar" />
			<SidebarInset className="min-w-0 px-4 pt-8 pb-12 sm:px-8">
				<AppMobileHeader className="-mx-4 -mt-8 mb-6 sm:-mx-8" />
				{header && (
					<header className="flex h-16 shrink-0 items-center gap-2 px-4">
						{header}
					</header>
				)}
				{children}
			</SidebarInset>
		</SidebarProvider>
	);
}
