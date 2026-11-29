/**
 * Service workers can be terminated between fetches, which clears this
 * module's in-memory controller list. The controller page re-registers its
 * MessagePort when it receives the startup/revive notification below.
 *
 * Route every Scramjet URL through the worker even while that registration
 * is being restored. Otherwise the request falls through to GitHub Pages,
 * which responds with its own HTML 404 instead of reaching the proxy.
 */
export declare function shouldRoute(event: FetchEvent): boolean;
export declare function route(event: FetchEvent): Promise<Response>;
