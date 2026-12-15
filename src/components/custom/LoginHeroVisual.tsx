import { BookOpenText, Briefcase, Calculator, FileText } from "lucide-react";

import { cn } from "~/lib/utils";
import { BrandLogo } from "./BrandLogo";

/*
 * Login brand illustration: a guided conversation flows into the RAISE
 * analysis engine, which produces structured documents.
 *
 * Drawn on a 460 × 300 design grid. Everything is positioned in percentages
 * and sized in container-query units (cqw), so the whole composition scales
 * as one piece with the panel width.
 */

const W = 460;
const H = 300;
const x = (v: number) => `${(v / W) * 100}%`;
const y = (v: number) => `${(v / H) * 100}%`;

const ENGINE = { cx: 232, cy: 150 };
const DOC_X = 322;
const DOC_H = 50;

const documents = [
	{ label: "SRD", hint: "Software requirements", icon: FileText, top: 22 },
	{ label: "BRD", hint: "Business requirements", icon: Briefcase, top: 90 },
	{ label: "User Stories", hint: "Epics & criteria", icon: BookOpenText, top: 158 },
	{ label: "Estimates", hint: "Three-point", icon: Calculator, top: 226 },
];

const float = "motion-safe:animate-[raise-float_7s_ease-in-out_infinite]";

export function LoginHeroVisual({ className }: { className?: string }) {
	return (
		<div
			aria-hidden
			className={cn("relative w-full select-none [container-type:inline-size]", className)}
			style={{ aspectRatio: `${W} / ${H}` }}
		>
			{/* Connections */}
			<svg viewBox={`0 0 ${W} ${H}`} className="absolute inset-0 size-full overflow-visible" fill="none">
				<defs>
					<linearGradient id="raise-link" x1="0" x2="1">
						<stop offset="0" stopColor="#E9BD63" stopOpacity="0.15" />
						<stop offset="1" stopColor="#E9BD63" stopOpacity="0.6" />
					</linearGradient>
				</defs>
				{/* conversation → engine */}
				<path d={`M138 ${ENGINE.cy} H178`} stroke="url(#raise-link)" strokeWidth="1.2" />
				<path
					d={`M138 ${ENGINE.cy} H178`}
					stroke="#E9BD63"
					strokeOpacity="0.8"
					strokeWidth="1.2"
					strokeDasharray="3 9"
					className="motion-safe:animate-[raise-dash_1.8s_linear_infinite]"
				/>
				<circle cx="138" cy={ENGINE.cy} r="2.5" fill="#E9BD63" />
				{/* engine → documents */}
				{documents.map((d) => {
					const ty = d.top + DOC_H / 2;
					const path = `M286 ${ENGINE.cy} C304 ${ENGINE.cy} 302 ${ty} ${DOC_X} ${ty}`;
					return (
						<g key={d.label}>
							<path d={path} stroke="url(#raise-link)" strokeWidth="1.2" />
							<path
								d={path}
								stroke="#E9BD63"
								strokeOpacity="0.75"
								strokeWidth="1.2"
								strokeDasharray="3 9"
								className="motion-safe:animate-[raise-dash_1.8s_linear_infinite]"
							/>
							<circle cx={DOC_X} cy={ty} r="2.5" fill="#D99A22" />
						</g>
					);
				})}
				<circle cx="286" cy={ENGINE.cy} r="2.5" fill="#E9BD63" />
			</svg>

			{/* Conversation */}
			<div
				className={cn(
					"absolute -translate-y-1/2 rounded-[2.6cqw] border border-white/10 bg-white/[0.06] p-[2.6cqw] shadow-[0_18px_40px_-18px_rgba(0,0,0,0.6)] backdrop-blur-md",
					float,
				)}
				style={{ left: 0, top: "50%", width: x(138) }}
			>
				<div className="mb-[2cqw] flex items-center gap-[1.2cqw] text-[1.75cqw] font-semibold uppercase tracking-[0.18em] text-raise-champagne/80">
					<span className="size-[1.3cqw] rounded-full bg-raise-gold" />
					Requirements
				</div>
				<div className="flex flex-col gap-[1.5cqw] text-[2cqw] leading-snug">
					<p className="w-[88%] rounded-[1.6cqw] rounded-tl-sm bg-white/10 px-[1.8cqw] py-[1.2cqw] text-raise-ivory/85">
						What problem are we solving?
					</p>
					<p className="ml-auto w-[88%] rounded-[1.6cqw] rounded-tr-sm bg-raise-gold/20 px-[1.8cqw] py-[1.2cqw] text-raise-champagne">
						Specs take our team days to write.
					</p>
					<div className="flex gap-[0.8cqw] pl-[1cqw] pt-[0.4cqw]">
						{[0, 150, 300].map((delay) => (
							<span
								key={delay}
								className="size-[1.1cqw] rounded-full bg-raise-ivory/40 motion-safe:animate-pulse"
								style={{ animationDelay: `${delay}ms` }}
							/>
						))}
					</div>
				</div>
			</div>

			{/* Engine */}
			<div
				className="absolute -translate-x-1/2 -translate-y-1/2"
				style={{ left: x(ENGINE.cx), top: y(ENGINE.cy) }}
			>
				<div className="absolute left-1/2 top-1/2 size-[36cqw] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[radial-gradient(circle,rgba(217,154,34,0.28),transparent_62%)]" />
				<div className="absolute left-1/2 top-1/2 size-[24cqw] -translate-x-1/2 -translate-y-1/2 rounded-full border border-dashed border-raise-champagne/35 motion-safe:animate-[spin_40s_linear_infinite]" />
				<div className="absolute left-1/2 top-1/2 size-[20cqw] -translate-x-1/2 -translate-y-1/2 rounded-full border border-raise-champagne/25 bg-raise-teal-dark/40" />
				<div className="relative size-[16cqw] rounded-full shadow-[0_0_40px_rgba(233,189,99,0.25)] [&>img]:!size-full">
					<BrandLogo size={160} className="ring-1 ring-raise-champagne/50" />
				</div>
				<p className="absolute left-1/2 top-[calc(100%+5cqw)] -translate-x-1/2 whitespace-nowrap text-[1.75cqw] font-semibold uppercase tracking-[0.22em] text-raise-champagne/75">
					AI analysis
				</p>
			</div>

			{/* Documents */}
			{documents.map((d, i) => (
				<div
					key={d.label}
					className={cn(
						"absolute flex items-center gap-[1.8cqw] rounded-[2.2cqw] border border-white/10 bg-white/[0.07] px-[2cqw] shadow-[0_14px_32px_-16px_rgba(0,0,0,0.65)] backdrop-blur-md",
						float,
					)}
					style={{
						left: x(DOC_X),
						top: y(d.top),
						width: x(W - DOC_X),
						height: y(DOC_H),
						animationDelay: `${-i * 1.4}s`,
					}}
				>
					<span className="flex size-[6.6cqw] shrink-0 items-center justify-center rounded-[1.4cqw] bg-raise-gold/15 text-raise-champagne">
						<d.icon className="size-[3.6cqw]" strokeWidth={1.75} />
					</span>
					<span className="flex min-w-0 flex-col">
						<span className="truncate text-[2.4cqw] font-semibold leading-tight text-raise-ivory">
							{d.label}
						</span>
						<span className="truncate text-[1.7cqw] leading-tight text-raise-ivory/55">{d.hint}</span>
					</span>
				</div>
			))}
		</div>
	);
}

export default LoginHeroVisual;
