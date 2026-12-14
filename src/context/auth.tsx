import { createContext, useContext, useState, useEffect } from "react";

interface User {
	email: string;
	// Add other user properties as needed
}

interface AuthContextType {
	user: User | null;
	token: string | null;
	signIn: (email: string, token: string, remember: boolean) => void;
	signOut: () => void;
	isAuthenticated: boolean;
	isLoading: boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
	const [user, setUser] = useState<User | null>(null);
	const [token, setToken] = useState<string | null>(null);
	const [isLoading, setIsLoading] = useState(true);

	// On mount, check for existing token in storage
	useEffect(() => {
		const storedToken =
			localStorage.getItem("token") || sessionStorage.getItem("token");
		const storedUser =
			localStorage.getItem("user") || sessionStorage.getItem("user");

		if (storedToken && storedUser) {
			setToken(storedToken);
			setUser(JSON.parse(storedUser));
		}
		setIsLoading(false);
	}, []);

	const signIn = (email: string, newToken: string, remember: boolean) => {
		const userData: User = { email };
		const storage = remember ? localStorage : sessionStorage;

		// Store in selected storage
		storage.setItem("token", newToken);
		storage.setItem("user", JSON.stringify(userData));

		// Update state
		setToken(newToken);
		setUser(userData);
	};

	const signOut = () => {
		// Clear both storages
		localStorage.removeItem("token");
		localStorage.removeItem("user");
		sessionStorage.removeItem("token");
		sessionStorage.removeItem("user");

		// Clear state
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
