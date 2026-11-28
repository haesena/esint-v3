/**
 * Where to go after logging in. Only same-site paths are allowed, so a crafted
 * `?redirect=https://evil.example` link can't send people elsewhere.
 */
export function safeRedirect(target: string | null | undefined, fallback = '/'): string {
	if (!target || !target.startsWith('/') || target.startsWith('//') || target.startsWith('/\\')) {
		return fallback;
	}
	return target;
}

/** Pages that can be opened without being logged in. */
const PUBLIC_PATHS = ['/login', '/signup', '/reset-password'];

export function isPublicPath(pathname: string): boolean {
	return PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(p + '/'));
}
