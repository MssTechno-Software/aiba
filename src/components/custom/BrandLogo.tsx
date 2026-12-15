import { cn } from "~/lib/utils";

export const BRAND_NAME = "RAISE";
export const BRAND_FULL_NAME =
	"Requirements Analysis and Intelligent Specification Engine";

type BrandLogoProps = {
	/** Rendered width/height in pixels. The logo is square and is never stretched. */
	size?: number;
	className?: string;
};

/**
 * The official RAISE logo. Rendered as supplied — clipped to its own circular
 * gold frame so the square image corners never show on coloured surfaces.
 */
export function BrandLogo({ size = 96, className }: BrandLogoProps) {
	const src = size <= 96 ? "/logo-192.png" : "/logo.jpg";

	return (
		<img
			src={src}
			alt={`${BRAND_NAME} — ${BRAND_FULL_NAME}`}
			width={size}
			height={size}
			style={{ width: size, height: size }}
			className={cn("shrink-0 rounded-full object-contain select-none", className)}
			draggable={false}
		/>
	);
}

export default BrandLogo;
