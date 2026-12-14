import { Outlet } from "react-router";
import Dashboard from "../app/dashboard";

const DashboardLayout = () => {
	return (
		<>
			<Dashboard>
				<Outlet />
			</Dashboard>
		</>
	);
};

export default DashboardLayout;
