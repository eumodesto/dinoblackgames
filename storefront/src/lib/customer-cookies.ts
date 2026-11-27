/** Cookies da sessão do cliente (Supabase Auth). Compartilhado entre o servidor e o middleware. */
export const CUSTOMER_ACCESS_COOKIE = "dino_sb_access";
export const CUSTOMER_REFRESH_COOKIE = "dino_sb_refresh";
export const CUSTOMER_COOKIE_MAX_AGE = 60 * 60 * 24 * 30;
