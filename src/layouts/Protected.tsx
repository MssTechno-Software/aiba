import { Loader2 } from "lucide-react";
import { Outlet, Navigate } from "react-router";
import { useAuth } from "~/context";

const ProtectedLayout = () => {
	const { isAuthenticated, isLoading } = useAuth();

	if (!isAuthenticated && !isLoading) {
		return <Navigate to="/sign-in" />;
	}

	return (
		<>
			{isLoading ? (
				<div className="flex justify-center items-center h-screen">
					<Loader2 className="size-12 animate-spin text-primary" />
				</div>
			) : (
				<Outlet />
			)}
		</>
	);
};

export default ProtectedLayout;
