import { useEffect, useState } from "react";

import { cn } from "~/lib/utils";
import type { OutlineItem } from "~/lib/document-content";

/** Tracks which section is currently at the top of the viewport. */
export function useActiveSection(ids: string[]): string | undefined {
	const [active, setActive] = useState<string | undefined>(ids[0]);
	const idsKey = ids.join("|");

	useEffect(() => {
		const elements = ids
			.map((id) => document.getElementById(id))
			.filter((el): el is HTMLElement => !!el);
		if (!elements.length) return;

		const visible = new Map<string, number>();
		const observer = new IntersectionObserver(
			(entries) => {
				for (const entry of entries) {
					if (entry.isIntersecting) visible.set(entry.target.id, entry.boundingClientRect.top);
					else visible.delete(entry.target.id);
				}
				if (visible.size) {
					// The first section (in document order) that is on screen.
					const first = ids.find((id) => visible.has(id));
					if (first) setActive(first);
				}
			},
			{ rootMargin: "-96px 0px -55% 0px" },
		);
		elements.forEach((el) => observer.observe(el));
		return () => observer.disconnect();
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [idsKey]);

	return active;
}

export const scrollToSection = (id: string) => {
	const el = document.getElementById(id);
	if (!el) return;
	el.scrollIntoView({ behavior: "smooth", block: "start" });
	// Move keyboard focus to the section without scrolling twice.
	el.setAttribute("tabindex", "-1");
	el.focus({ preventScroll: true });
};

type DocumentOutlineProps = {
	items: OutlineItem[];
	className?: string;
	title?: string;
};

export function DocumentOutline({ items, className, title = "Outline" }: DocumentOutlineProps) {
	const ids = items.flatMap((item) => [item.id, ...item.children.map((child) => child.id)]);
	const active = useActiveSection(ids);

	return (
		<nav aria-label="Document outline" className={cn("flex flex-col gap-2", className)}>
			<p className="px-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
				{title}
			</p>
			<ol className="flex flex-col gap-0.5">
				{items.map((item) => (
					<li key={item.id}>
						<OutlineLink item={item} active={active} />
						{item.children.length > 0 && (
							<ol className="ml-3 mt-0.5 flex flex-col gap-0.5 border-l border-raise-border/70 pl-2">
								{item.children.map((child) => (
									<li key={child.id}>
										<OutlineLink item={child} active={active} small />
									</li>
								))}
							</ol>
						)}
					</li>
				))}
			</ol>
		</nav>
	);
}

function OutlineLink({ item, active, small }: { item: OutlineItem; active?: string; small?: boolean }) {
	const isActive = active === item.id;
	return (
		<button
			type="button"
			onClick={() => scrollToSection(item.id)}
			aria-current={isActive ? "location" : undefined}
			className={cn(
				"flex w-full items-baseline gap-2 rounded-md px-2 py-1 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40",
				small ? "text-xs" : "text-[13px]",
				isActive
					? "bg-raise-surface font-semibold text-primary"
					: "text-muted-foreground hover:bg-raise-surface/50 hover:text-foreground",
			)}
		>
			{item.number && (
				<span className={cn("shrink-0 tabular-nums", isActive ? "text-raise-gold" : "text-muted-foreground/70")}>
					{item.number}
				</span>
			)}
			<span className="min-w-0 truncate">{item.title}</span>
		</button>
	);
}

export default DocumentOutline;
