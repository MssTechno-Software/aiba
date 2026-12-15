import { Component, type ErrorInfo, type ReactNode } from "react";
import { useLocation } from "react-router";

import { Button } from "~/components/ui/button";
import { BrandLogo } from "./BrandLogo";

type Props = { children: ReactNode; resetKey?: string };
type State = { error: Error | null };

// A lazily loaded page can fail to load after a new release is deployed.
const isChunkLoadError = (error: Error) =>
	/Failed to fetch dynamically imported module|Importing a module script failed|ChunkLoadError|error loading dynamically imported module/i.test(
		`${error.name} ${error.message}`,
	);

class ErrorBoundaryInner extends Component<Props, State> {
	state: State = { error: null };

	static getDerivedStateFromError(error: Error): State {
		return { error };
	}

	componentDidCatch(error: Error, info: ErrorInfo) {
		// Developer diagnostics only — never rendered.
		console.groupCollapsed("[RAISE] Unhandled UI error");
		console.error(error);
		console.error("Component stack:", info.componentStack);
		console.groupEnd();
	}

	componentDidUpdate(prev: Props) {
		// Navigating to another page clears the error.
		if (this.state.error && prev.resetKey !== this.props.resetKey) {
			this.setState({ error: null });
		}
	}

	render() {
		const { error } = this.state;
		if (!error) return this.props.children;

		const chunkError = isChunkLoadError(error);

		return (
			<div
				role="alert"
				className="flex min-h-svh flex-col items-center justify-center gap-6 bg-background p-6 text-center"
			>
				<BrandLogo size={112} className="shadow-soft" />
				<div className="flex max-w-md flex-col gap-2">
					<h1 className="text-2xl font-semibold">
						{chunkError ? "A new version of RAISE is available" : "Something went wrong on this page"}
					</h1>
					<p className="text-sm leading-relaxed text-muted-foreground">
						{chunkError
							? "Reload the page to load the latest version."
							: "An unexpected problem stopped this page from loading. Reload the page to try again. If it keeps happening, contact your administrator."}
					</p>
				</div>
				<div className="flex gap-3">
					<Button onClick={() => window.location.reload()}>Reload page</Button>
					{!chunkError && (
						<Button variant="outline" onClick={() => window.location.assign("/")}>
							Go to Requirements
						</Button>
					)}
				</div>
			</div>
		);
	}
}

/** Catches rendering errors anywhere in the app. Must be rendered inside the router. */
export function ErrorBoundary({ children }: { children: ReactNode }) {
	const location = useLocation();

	return (
		<ErrorBoundaryInner resetKey={location.pathname}>{children}</ErrorBoundaryInner>
	);
}

export default ErrorBoundary;
