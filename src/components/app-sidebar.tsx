import * as React from "react";
import { LogOut, LucideHome, Menu } from "lucide-react";

import {
	Sidebar,
	SidebarContent,
	SidebarFooter,
	SidebarGroup,
	SidebarHeader,
	SidebarMenu,
	SidebarMenuButton,
	SidebarMenuItem,
} from "./ui/sidebar";
import { Link } from "react-router";
import { Button } from "./ui/button";
import { useAuth } from "~/context";

// This is sample data.
const data = {
	navMain: [
		{
			title: "Requirements",
			url: "/",
			icon: LucideHome,
			isActive: true,
		},
	],
};

export function AppSidebar({ ...props }: React.ComponentProps<typeof Sidebar>) {
	const { signOut } = useAuth();

	const handleLogout = () => {
		signOut();
	};

	return (
		<Sidebar variant="sidebar" {...props}>
			<SidebarHeader className="flex flex-row items-center justify-center">
				<Menu className="size-6" />
				<div className="flex items-center gap-2 py-3 px-6">
					<img src="/247labs.svg" alt="logo" className="h-7" />
					<div className="w-px h-7 bg-[#E0E0E0]" />
					<img src="/AIBA.svg" alt="logo-text" className="h-4" />
				</div>
			</SidebarHeader>
			<SidebarContent className="pt-4">
				<SidebarGroup>
					<SidebarMenu className="gap-2">
						{data.navMain.map((item) => (
							<SidebarMenuItem key={item.title}>
								<SidebarMenuButton isActive={item.isActive} asChild>
									<Link to={item.url} className="font-medium">
										<item.icon className="size-4" />
										{item.title}
									</Link>
								</SidebarMenuButton>
							</SidebarMenuItem>
						))}
					</SidebarMenu>
				</SidebarGroup>
			</SidebarContent>
			<SidebarFooter>
				<Button variant="ghost" onClick={handleLogout}>
					<LogOut className="size-4" />
					Logout
				</Button>
			</SidebarFooter>
		</Sidebar>
	);
}
