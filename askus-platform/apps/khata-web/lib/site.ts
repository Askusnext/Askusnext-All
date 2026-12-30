/** The website lives under this address, inside the solutions website. next.config.ts uses the same one. */
export const HOME = '/khata';
/** Links and the router add it by themselves. Everything else, such as a picture or a link to send to someone, needs it. */
export const at = (path: string) => HOME + path;
/** The Askus API, the same one the other Askus websites use. */
export const ASKUS_API = process.env.NEXT_PUBLIC_API_BASE_URL || 'http://localhost:4000/api';
