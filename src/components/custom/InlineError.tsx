import { AlertCircle, X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import { cn } from "~/lib/utils";
import { getErrorMessage } from "~/services/errors";

type InlineErrorProps = {
	/** An error from the API layer (or anything thrown). Its safe message is shown. */
	error?: unknown;
	/** Use instead of `error` for a message that is already user-friendly. */
	message?: string;
	/** Short heading saying what failed, e.g. "Couldn't load projects". */
	title?: string;
	/** Optional next step, e.g. a Retry button. */
	action?: ReactNode;
	/** Show the × button. Dismissing only hides this alert; it changes no data. */
	dismissible?: boolean;
	className?: string;
};

/**
 * Subtle, on-page error notice in the RAISE style. Renders nothing without an error.
 *
 * On-page errors stay visible until the user dismisses them (or the failed
 * action succeeds). A new error — including the same failure happening
 * again — shows the alert again.
 */
export function InlineError({
	error,
	message,
	title,
	action,
	dismissible = true,
	className,
}: InlineErrorProps) {
	const [dismissed, setDismissed] = useState(false);

	// Each failure produces a new error object, so a repeat failure re-opens the alert.
	useEffect(() => {
		setDismissed(false);
	}, [error, message]);

	if ((!error && !message) || dismissed) return null;

	const text = message ?? getErrorMessage(error);

	return (
		<div
			role="alert"
			className={cn(
				"flex w-full items-start gap-3 rounded-lg border border-destructive/20 border-l-[3px] border-l-destructive bg-card py-3 pl-4 pr-2 text-left shadow-soft animate-in fade-in-0 slide-in-from-top-1 duration-200",
				className,
			)}
		>
			<AlertCircle className="mt-0.5 size-4 shrink-0 text-destructive" />
			<div className="flex min-w-0 flex-1 flex-col gap-3 sm:flex-row sm:items-center">
				<div className="flex min-w-0 flex-1 flex-col gap-0.5">
					{title && (
						<p className="font-display text-sm font-semibold text-foreground">
							{title}
						</p>
					)}
					<p className="break-words text-sm leading-relaxed text-muted-foreground">
						{text}
					</p>
				</div>
				{action && <div className="shrink-0">{action}</div>}
			</div>
			{dismissible && (
				<button
					type="button"
					onClick={() => setDismissed(true)}
					aria-label="Dismiss this message"
					title="Dismiss"
					className="-my-1 shrink-0 rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-raise-surface hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
				>
					<X className="size-4" />
				</button>
			)}
		</div>
	);
}

export default InlineError;
