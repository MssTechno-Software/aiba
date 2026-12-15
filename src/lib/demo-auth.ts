/*
 * Frontend-only demo sign-in.
 *
 * There is no authentication API. The credentials below are the ones the app
 * already used and are compiled into the JavaScript bundle, so anyone can read
 * them. This only gates the UI for demos; it is NOT secure authentication.
 */

const DEMO_EMAIL = "admin@raise.com";
const DEMO_PASSWORD = "admin";

/** Session marker stored after a successful sign-in (value unchanged from before). */
export const DEMO_SESSION_TOKEN = "1234567890";

// Email addresses are case-insensitive; the password must match exactly.
const normaliseEmail = (email: string) => email.trim().toLowerCase();

export function verifyCredentials(email: string, password: string): boolean {
	return normaliseEmail(email) === DEMO_EMAIL && password === DEMO_PASSWORD;
}

/** True only for a session that a successful sign-in would have written. */
export function isValidStoredSession(token: string | null, userJson: string | null): boolean {
	if (token !== DEMO_SESSION_TOKEN || !userJson) return false;
	try {
		const user = JSON.parse(userJson) as { email?: unknown };
		return typeof user.email === "string" && normaliseEmail(user.email) === DEMO_EMAIL;
	} catch {
		return false;
	}
}
