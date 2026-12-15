import * as React from "react";
import { ChevronLeft, ChevronRight, ClipboardList, LogOut } from "lucide-react";
import { Link, useLocation } from "react-router";

import {
	Sidebar,
	SidebarContent,
	SidebarFooter,
	SidebarGroup,
	SidebarHeader,
	SidebarMenu,
	SidebarMenuButton,
	SidebarMenuItem,
	useSidebar,
} from "./ui/sidebar";
import { useAuth } from "~/context";
import { cn } from "~/lib/utils";
import { BrandLogo, BRAND_NAME } from "./custom/BrandLogo";

const BRAND_SUBTITLE = "Requirements Analysis & Intelligent Specification Engine";

// Sidebar navigation items. Project pages belong to Requirements.
const navMain = [
	{
		title: "Requirements",
		url: "/",
		icon: ClipboardList,
		isActive: (pathname: string) => pathname === "/" || pathname.startsWith("/project"),
	},
];

const itemClass =
	"h-9 gap-3 rounded-md px-2.5 text-[13px] font-medium text-sidebar-foreground/75 transition-colors duration-200 hover:bg-sidebar-accent/50 hover:text-sidebar-foreground [&>svg]:size-[18px]";

function MenuToggle({ className }: { className?: string }) {
	const { toggleSidebar, state, isMobile, openMobile } = useSidebar();
	const expanded = isMobile ? openMobile : state === "expanded";

	return (
		<button
			type="button"
			onClick={toggleSidebar}
			aria-label={expanded ? "Collapse sidebar" : "Expand sidebar"}
			aria-expanded={expanded}
			title={expanded ? "Collapse sidebar" : "Expand sidebar"}
			className={cn(
				"flex size-7 shrink-0 items-center justify-center rounded-md text-current opacity-60 transition-all duration-200 hover:bg-white/10 hover:text-raise-champagne hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-raise-gold",
				className,
			)}
		>
			{expanded ? <ChevronRight className="size-4" /> : <ChevronLeft className="size-4" />}
		</button>
	);
}

function BrandMark({ subtitle = true }: { subtitle?: boolean }) {
	return (
		<Link to="/" aria-label={`${BRAND_NAME} home`} className="flex min-w-0 items-center gap-2.5 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-raise-gold">
			<BrandLogo size={36} className="ring-1 ring-raise-champagne/40" />
			{subtitle && (
				<span className="text-[10.5px] font-medium leading-snug text-raise-champagne/85">
					{BRAND_SUBTITLE}
				</span>
			)}
		</Link>
	);
}

export function AppSidebar({ ...props }: React.ComponentProps<typeof Sidebar>) {
	const { signOut } = useAuth();
	const { pathname } = useLocation();
	const { isMobile, setOpenMobile } = useSidebar();

	// Close the mobile drawer after choosing a destination.
	const closeDrawer = () => isMobile && setOpenMobile(false);

	return (
		<Sidebar collapsible="icon" {...props}>
			<SidebarHeader className="gap-3 border-b border-sidebar-border px-3 py-3 group-data-[collapsible=icon]:items-center group-data-[collapsible=icon]:px-2">
				<div className="flex items-start gap-2 group-data-[collapsible=icon]:flex-col-reverse group-data-[collapsible=icon]:items-center group-data-[collapsible=icon]:gap-2">
					<div className="min-w-0 flex-1 group-data-[collapsible=icon]:hidden">
						<BrandMark />
					</div>
					<Link
						to="/"
						aria-label={`${BRAND_NAME} home`}
						className="hidden rounded-full group-data-[collapsible=icon]:block"
					>
						<BrandLogo size={32} className="ring-1 ring-raise-champagne/40" />
					</Link>
					<MenuToggle className="-mr-1 group-data-[collapsible=icon]:mr-0" />
				</div>
			</SidebarHeader>

			<SidebarContent>
				<SidebarGroup className="px-2 py-3">
					<SidebarMenu className="gap-1">
						{navMain.map((item) => (
							<SidebarMenuItem key={item.title}>
								<SidebarMenuButton
									asChild
									isActive={item.isActive(pathname)}
									tooltip={item.title}
									className={cn(
										itemClass,
										"relative data-[active=true]:bg-sidebar-accent data-[active=true]:text-sidebar-accent-foreground data-[active=true]:before:absolute data-[active=true]:before:inset-y-2 data-[active=true]:before:left-0 data-[active=true]:before:w-[3px] data-[active=true]:before:rounded-full data-[active=true]:before:bg-raise-gold",
									)}
								>
									<Link to={item.url} onClick={closeDrawer}>
										<item.icon strokeWidth={1.75} />
										<span>{item.title}</span>
									</Link>
								</SidebarMenuButton>
							</SidebarMenuItem>
						))}
					</SidebarMenu>
				</SidebarGroup>
			</SidebarContent>

			<SidebarFooter className="border-t border-sidebar-border px-2 py-2">
				<SidebarMenu>
					<SidebarMenuItem>
						<SidebarMenuButton
							onClick={signOut}
							tooltip="Logout"
							className={cn(itemClass, "hover:text-raise-champagne")}
						>
							<LogOut strokeWidth={1.75} />
							<span>Logout</span>
						</SidebarMenuButton>
					</SidebarMenuItem>
				</SidebarMenu>
			</SidebarFooter>
		</Sidebar>
	);
}

/** Compact top bar shown only on small screens, where the sidebar is a drawer. */
export function AppMobileHeader({ className }: { className?: string }) {
	return (
		<div
			className={cn(
				"sticky top-0 z-20 flex h-14 items-center gap-2 border-b border-sidebar-border bg-sidebar px-3 text-sidebar-foreground md:hidden",
				className,
			)}
		>
			<div className="min-w-0 flex-1">
				<BrandMark />
			</div>
			<MenuToggle />
		</div>
	);
}
