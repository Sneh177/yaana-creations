/** Session cookie gets the Secure flag unless explicitly turned off for plain-http local dev — never in production (L5). */
export const cookieSecure = (env: Record<string, string | undefined> = process.env) =>
  env.NODE_ENV === 'production' || env.SESSION_COOKIE_SECURE !== 'false';
