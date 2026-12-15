import { Outlet, Navigate } from "react-router";

import { useAuth } from "~/context";
import ScreenLoader from "~/components/custom/ScreenLoader";

const AuthLayout = () => {
	const { isAuthenticated, isLoading } = useAuth();

	if (isAuthenticated && !isLoading) {
		return <Navigate to="/" />;
	}

	return <>{isLoading ? <ScreenLoader /> : <Outlet />}</>;
};

export default AuthLayout;
