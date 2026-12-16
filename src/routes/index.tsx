import { BrowserRouter, Route, Routes } from "react-router";
import { Suspense, lazy } from "react";

import { ScreenLoader } from "~/components";
import { ErrorBoundary } from "~/components/custom/ErrorBoundary";

// Dynamically import the Layout components
const RootLayout = lazy(() => import("~/layouts/Root"));
const AuthLayout = lazy(() => import("~/layouts/Auth"));
const ProtectedLayout = lazy(() => import("~/layouts/Protected"));
const DashboardLayout = lazy(() => import("~/layouts/Dashboard"));

// Dynamically import the route components
const Home = lazy(() => import("~/app/home"));
const SignIn = lazy(() => import("~/app/sign-in"));
const Project = lazy(() => import("~/app/project"));
const DocumentEditor = lazy(() => import("~/app/document-editor"));

const Router = () => {
	return (
		<BrowserRouter>
			<ErrorBoundary>
				<Suspense fallback={<ScreenLoader />}>
					<Routes>
						<Route element={<RootLayout />}>
							<Route element={<ProtectedLayout />}>
								<Route element={<DashboardLayout />}>
									<Route path="/" element={<Home />} />
									<Route path="/project/:id" element={<Project />} />
									<Route
										path="/project/:id/documents/:docType/edit"
										element={<DocumentEditor />}
									/>
								</Route>
							</Route>

							<Route element={<AuthLayout />}>
								<Route path="/sign-in" element={<SignIn />} />
							</Route>
						</Route>
					</Routes>
				</Suspense>
			</ErrorBoundary>
		</BrowserRouter>
	);
};

export default Router;
