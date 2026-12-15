import { LoginForm } from "~/components/login-form";
import { LoginHeroVisual } from "~/components/custom/LoginHeroVisual";
import {
	BRAND_FULL_NAME,
	BRAND_NAME,
} from "~/components/custom/BrandLogo";

export default function Page() {
	return (
		<div className="flex min-h-svh w-full flex-col bg-background lg:grid lg:grid-cols-[minmax(0,51fr)_minmax(0,49fr)]">
			{/* Brand panel (desktop) */}
			<aside className="relative hidden overflow-hidden bg-raise-teal-dark text-raise-ivory lg:flex lg:flex-col lg:px-14 lg:py-10 xl:px-20">
				{/* Soft light — keeps the focus on the illustration */}
				<div
					aria-hidden
					className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_35%,rgba(11,98,91,0.7),transparent_65%)]"
				/>
				<div
					aria-hidden
					className="pointer-events-none absolute -right-48 -top-48 size-[34rem] rounded-full border border-raise-champagne/[0.07]"
				/>

				{/* Brand header */}
				<header className="relative">
					<span className="font-display text-xs font-semibold uppercase tracking-[0.4em] text-raise-champagne">
						{BRAND_NAME}
					</span>
				</header>

				{/* Hero */}
				<div className="relative flex flex-1 flex-col justify-center gap-12 py-10 [@media(max-height:820px)]:gap-8 [@media(max-height:820px)]:py-6">
					<LoginHeroVisual className="max-w-[540px] [@media(max-height:820px)]:max-w-[400px]" />

					<div className="flex max-w-[38rem] flex-col items-start">
						<div className="flex items-center gap-3">
							<span className="text-[10.5px] font-semibold uppercase leading-relaxed tracking-[0.18em] text-raise-champagne [text-wrap:balance]">
								{BRAND_FULL_NAME}
							</span>
						</div>
						<h1 className="mt-5 font-display text-[2.15rem] font-semibold leading-[1.12] tracking-[-0.015em] text-raise-ivory xl:text-[2.55rem] [@media(max-height:820px)]:text-[1.9rem]">
							<span className="block">From conversations</span>
							<span className="block">
								to complete <span className="text-raise-champagne">specifications.</span>
							</span>
						</h1>
						<p className="mt-6 max-w-[26rem] border-l border-raise-gold/60 pl-5 text-[15px] leading-7 text-raise-ivory/75">
							Capture requirements through guided AI dialogue and generate BRD,
							SRD and estimates with confidence.
						</p>
					</div>
				</div>

				{/* Footer */}
				<footer className="relative flex items-center gap-3 text-xs tracking-wide text-raise-ivory/45">
					<span>© {new Date().getFullYear()} · All rights reserved</span>
				</footer>
			</aside>

			{/* Brand band (mobile / tablet) — the login card below carries the logo */}
			<div className="relative overflow-hidden bg-raise-teal-dark px-6 py-7 text-raise-ivory sm:px-10 lg:hidden">
				<div
					aria-hidden
					className="pointer-events-none absolute -right-20 -top-24 size-56 rounded-full border border-raise-champagne/[0.12]"
				/>
				<p className="relative max-w-md font-display text-xl font-semibold leading-snug [text-wrap:balance] sm:text-2xl">
					From conversations to complete specifications.
				</p>
			</div>

			{/* Form panel */}
			<main className="flex flex-1 items-center justify-center p-6 md:p-10">
				<div className="w-full max-w-sm">
					<LoginForm />
				</div>
			</main>
		</div>
	);
}
