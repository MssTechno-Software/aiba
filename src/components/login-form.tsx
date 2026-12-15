import { useRef, useState, FormEvent } from "react";
import { cn } from "~/lib/utils";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardHeader } from "~/components/ui/card";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { BrandLogo, BRAND_NAME, BRAND_FULL_NAME } from "./custom/BrandLogo";
import { Checkbox } from "./ui/checkbox";
import { useAuth } from "~/context";
import { EyeIcon, EyeOffIcon, Loader2 } from "lucide-react";
import { InlineError } from "./custom/InlineError";

const SIGN_IN_MIN_LOADING_MS = 500;

export function LoginForm({
	className,
	...props
}: React.ComponentPropsWithoutRef<"div">) {
	const [email, setEmail] = useState("");
	const [password, setPassword] = useState("");
	const [remember, setRemember] = useState(false);
	const [isPasswordVisible, setIsPasswordVisible] = useState(false);
	const [error, setError] = useState("");
	// Bumped on every failed attempt so a repeated error is shown again.
	const [errorAttempt, setErrorAttempt] = useState(0);

	const [isSigningIn, setIsSigningIn] = useState(false);
	// Synchronous guard: blocks a second submit before React re-renders.
	const submittingRef = useRef(false);

	const { signIn } = useAuth();

	const handleSubmit = async (e: FormEvent) => {
		e.preventDefault();
		if (submittingRef.current) return;

		submittingRef.current = true;
		setIsSigningIn(true);
		setError("");

		try {
			// The check itself is instant; a short pause keeps the loading state
			// readable instead of a flicker.
			await new Promise((resolve) => setTimeout(resolve, SIGN_IN_MIN_LOADING_MS));

			// Frontend-only check (see ~/lib/demo-auth). On success the auth layout
			// redirects to the dashboard; on failure no session is created.
			if (!signIn(email, password, remember)) {
				setError("Invalid email or password. Please try again.");
				setErrorAttempt((n) => n + 1);
			}
		} catch (error) {
			console.error("[RAISE] Sign-in error:", error);
			setError("We couldn't sign you in right now. Please try again.");
			setErrorAttempt((n) => n + 1);
		} finally {
			// Always restore the button, whatever happened.
			submittingRef.current = false;
			setIsSigningIn(false);
		}
	};

	return (
		<div className={cn("flex flex-col gap-6", className)} {...props}>
			<Card className="relative overflow-hidden border-border/80 shadow-elevated">
				<div className="raise-gold-rule absolute inset-x-0 top-0 h-0.5" />
				<CardHeader className="items-center gap-4 pb-6 pt-8 text-center">
					<BrandLogo size={112} className="shadow-soft" />
					<div className="flex flex-col gap-1.5">
						<h2 className="text-2xl font-semibold">Welcome to {BRAND_NAME}</h2>
						<p className="text-sm text-muted-foreground">{BRAND_FULL_NAME}</p>
					</div>
				</CardHeader>
				<CardContent>
					<form onSubmit={handleSubmit}>
						<div className="flex flex-col gap-6">
							<div className="grid gap-2">
								<Label htmlFor="email">Email</Label>
								<Input
									id="email"
									type="email"
									value={email}
									onChange={(e) => {
										setEmail(e.target.value);
										setError("");
									}}
									placeholder="m@example.com"
									pattern="^[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}$"
									required
								/>
							</div>
							<div className="grid gap-2">
								<div className="flex items-center">
									<Label htmlFor="password">Password</Label>
									<a
										href="#"
										className="ml-auto inline-block text-sm font-medium text-raise-teal-secondary underline-offset-4 transition-colors hover:text-raise-gold hover:underline"
									>
										Forgot your password?
									</a>
								</div>
								<div className="relative flex items-center">
									<Input
										id="password"
										type={isPasswordVisible ? "text" : "password"}
										value={password}
										onChange={(e) => {
											setPassword(e.target.value);
											setError("");
										}}
										className="pe-10"
										required
									/>
									<div className="absolute end-0 top-1/2 -translate-y-1/2">
										{isPasswordVisible ? (
											<Button
												variant="ghost"
												size="icon"
												onClick={() => setIsPasswordVisible(!isPasswordVisible)}
												className="text-muted-foreground hover:bg-transparent hover:text-primary"
											>
												<EyeIcon />
											</Button>
										) : (
											<Button
												variant="ghost"
												size="icon"
												onClick={() => setIsPasswordVisible(!isPasswordVisible)}
												className="text-muted-foreground hover:bg-transparent hover:text-primary"
											>
												<EyeOffIcon />
											</Button>
										)}
									</div>
								</div>
							</div>
							<div className="flex items-center space-x-2">
								<Checkbox
									id="remember"
									checked={remember}
									onCheckedChange={(checked) => setRemember(checked === true)}
								/>
								<label
									htmlFor="remember"
									className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70"
								>
									Remember me
								</label>
							</div>
							{error && (
								<InlineError key={errorAttempt} message={error} />
							)}
							<Button
								type="submit"
								disabled={isSigningIn}
								aria-busy={isSigningIn}
								className="h-11 w-full text-[15px] transition-all duration-200 disabled:opacity-90"
							>
								{isSigningIn ? (
									<span className="flex items-center gap-2 duration-200 animate-in fade-in">
										<Loader2 aria-hidden className="size-4 animate-spin text-raise-champagne" />
										Signing in...
									</span>
								) : (
									"Login"
								)}
							</Button>
							<span role="status" aria-live="polite" className="sr-only">
								{isSigningIn ? "Signing in" : ""}
							</span>
						</div>
					</form>
				</CardContent>
			</Card>
		</div>
	);
}
