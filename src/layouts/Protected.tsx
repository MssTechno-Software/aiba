import { Outlet, Navigate } from "react-router";
import { useAuth } from "~/context";
import ScreenLoader from "~/components/custom/ScreenLoader";

const ProtectedLayout = () => {
	const { isAuthenticated, isLoading } = useAuth();

	if (!isAuthenticated && !isLoading) {
		return <Navigate to="/sign-in" replace />;
	}

	return <>{isLoading ? <ScreenLoader /> : <Outlet />}</>;
};

export default ProtectedLayout;
