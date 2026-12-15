import { createContext, useContext, useState, useEffect } from "react";

import {
	DEMO_SESSION_TOKEN,
	isValidStoredSession,
	verifyCredentials,
} from "~/lib/demo-auth";
import { queryClient } from "~/services/query";

interface User {
	email: string;
}

interface AuthContextType {
	user: User | null;
	token: string | null;
	/** Checks the credentials; creates a session and returns true only if they match. */
	signIn: (email: string, password: string, remember: boolean) => boolean;
	signOut: () => void;
	isAuthenticated: boolean;
	isLoading: boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

function clearStoredSession() {
	for (const storage of [localStorage, sessionStorage]) {
		storage.removeItem("token");
		storage.removeItem("user");
	}
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
	const [user, setUser] = useState<User | null>(null);
	const [token, setToken] = useState<string | null>(null);
	const [isLoading, setIsLoading] = useState(true);

	// On mount, restore a session only if it is one a valid sign-in created.
	// Anything else (edited or leftover storage) is discarded.
	useEffect(() => {
		const storedToken =
			localStorage.getItem("token") || sessionStorage.getItem("token");
		const storedUser =
			localStorage.getItem("user") || sessionStorage.getItem("user");

		if (isValidStoredSession(storedToken, storedUser)) {
			setToken(storedToken);
			setUser(JSON.parse(storedUser as string));
		} else if (storedToken || storedUser) {
			clearStoredSession();
		}
		setIsLoading(false);
	}, []);

	const signIn = (email: string, password: string, remember: boolean) => {
		if (!verifyCredentials(email, password)) return false;

		const userData: User = { email: email.trim() };
		const newToken = DEMO_SESSION_TOKEN;
		const storage = remember ? localStorage : sessionStorage;

		storage.setItem("token", newToken);
		storage.setItem("user", JSON.stringify(userData));

		setToken(newToken);
		setUser(userData);
		return true;
	};

	const signOut = () => {
		clearStoredSession();
		// Drop all cached backend data, so the next sign-in loads it fresh.
		queryClient.clear();

		setToken(null);
		setUser(null);
	};

	const value = {
		user,
		token,
		signIn,
		signOut,
		isAuthenticated: !!token,
		isLoading,
	};

	return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
	const context = useContext(AuthContext);

	if (context === undefined) {
		throw new Error("useAuth must be used within an AuthProvider");
	}

	return context;
}
