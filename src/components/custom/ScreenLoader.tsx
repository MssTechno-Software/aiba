import { BrandLogo } from "./BrandLogo";

const ScreenLoader = () => {
	return (
		<div
			className="flex h-screen flex-col items-center justify-center gap-6 bg-background"
			role="status"
			aria-label="Loading RAISE"
		>
			<BrandLogo size={128} className="shadow-elevated motion-safe:animate-pulse" />
			<div className="relative h-0.5 w-28 overflow-hidden rounded-full bg-border">
				<div className="absolute inset-y-0 left-0 w-2/5 rounded-full bg-gradient-to-r from-raise-gold to-raise-champagne motion-safe:animate-[raise-slide_1.2s_ease-in-out_infinite]" />
			</div>
		</div>
	);
};

export default ScreenLoader;
