import { useState, FormEvent } from "react";
import { cn } from "~/lib/utils";
import { Button } from "~/components/ui/button";
import { Card, CardContent, CardHeader } from "~/components/ui/card";
import { Input } from "~/components/ui/input";
import { Label } from "~/components/ui/label";
import { AspectRatio } from "./ui/aspect-ratio";
import { Checkbox } from "./ui/checkbox";
import { useAuth } from "~/context";
import { EyeIcon, EyeOffIcon } from "lucide-react";

export function LoginForm({
	className,
	...props
}: React.ComponentPropsWithoutRef<"div">) {
	const [email, setEmail] = useState("");
	const [password, setPassword] = useState("");
	const [remember, setRemember] = useState(false);
	const [isPasswordVisible, setIsPasswordVisible] = useState(false);

	const { signIn } = useAuth();

	const handleSubmit = async (e: FormEvent) => {
		e.preventDefault();

		try {
			if (email === "admin@247labs.com" && password === "admin") {
				const token = "1234567890";
				signIn(email, token, remember);
			}
			// You might want to redirect here using react-router
		} catch (error) {
			console.error("Login error:", error);
			// Handle error (show error message to user)
		}
	};

	return (
		<div className={cn("flex flex-col gap-6", className)} {...props}>
			<Card>
				<CardHeader>
					<AspectRatio
						className="flex justify-center items-center"
						ratio={3 / 1}
					>
						<img src="/AIBA.svg" alt="AIBA" />
					</AspectRatio>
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
									onChange={(e) => setEmail(e.target.value)}
									placeholder="m@example.com"
									pattern="^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$"
									required
								/>
							</div>
							<div className="grid gap-2">
								<div className="flex items-center">
									<Label htmlFor="password">Password</Label>
									<a
										href="#"
										className="ml-auto inline-block text-sm underline-offset-4 hover:underline"
									>
										Forgot your password?
									</a>
								</div>
								<div className="relative flex items-center">
									<Input
										id="password"
										type={isPasswordVisible ? "text" : "password"}
										value={password}
										onChange={(e) => setPassword(e.target.value)}
										className="pe-10"
										// pattern="^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]{8,}$"
										required
									/>
									<div className="absolute end-0 top-1/2 -translate-y-1/2">
										{isPasswordVisible ? (
											<Button
												variant="ghost"
												size="icon"
												onClick={() => setIsPasswordVisible(!isPasswordVisible)}
												className="hover:bg-transparent"
											>
												<EyeIcon />
											</Button>
										) : (
											<Button
												variant="ghost"
												size="icon"
												onClick={() => setIsPasswordVisible(!isPasswordVisible)}
												className="hover:bg-transparent"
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
							<Button type="submit" className="w-full">
								Login
							</Button>
							{/* <Button variant="outline" className="w-full">
								Login with Google
							</Button> */}
						</div>
						{/* <div className="mt-4 text-center text-sm">
							Don&apos;t have an account?{" "}
							<a href="#" className="underline underline-offset-4">
								Sign up
							</a>
						</div> */}
					</form>
				</CardContent>
			</Card>
		</div>
	);
}
