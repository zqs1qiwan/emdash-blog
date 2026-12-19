import handler, { createScheduledHandler, PluginBridge } from "@emdash-cms/cloudflare/worker";

export { PluginBridge };

const PUBLIC_CACHE_TTL_SECONDS = 300;
const PUBLIC_CACHE_SWR_SECONDS = 600;
const BYPASS_PREFIXES = ["/_emdash", "/admin", "/api", "/search", "/_astro"];

function isCacheablePublicRequest(request: Request, url: URL): boolean {
	if (request.method !== "GET") return false;
	if (request.headers.has("Cookie") || request.headers.has("Authorization")) return false;
	const p = url.pathname;
	if (BYPASS_PREFIXES.some((prefix) => p === prefix || p.startsWith(prefix + "/"))) {
		return false;
	}
	return true;
}

const originalFetch = handler.fetch;

export default {
	...handler,
	async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
		const url = new URL(request.url);
		const cache = typeof caches !== "undefined" ? caches.default : null;
		const cacheable = cache && isCacheablePublicRequest(request, url);

		if (cache && cacheable) {
			const cached = await cache.match(request);
			if (cached) return cached;
		}

		const response = await originalFetch(request, env, ctx);

		if (
			cache &&
			cacheable &&
			response.status === 200 &&
			!response.headers.has("Set-Cookie")
		) {
			const ct = response.headers.get("Content-Type") || "";
			if (ct.includes("text/html") || ct.includes("application/xml") || ct.includes("application/rss+xml")) {
				const headers = new Headers(response.headers);
				headers.set(
					"Cache-Control",
					`public, max-age=60, s-maxage=${PUBLIC_CACHE_TTL_SECONDS}, stale-while-revalidate=${PUBLIC_CACHE_SWR_SECONDS}`
				);
				const cachedResponse = new Response(response.body, {
					status: response.status,
					statusText: response.statusText,
					headers,
				});
				ctx.waitUntil(cache.put(request, cachedResponse.clone()).catch(() => {}));
				return cachedResponse;
			}
		}

		return response;
	},
	scheduled: createScheduledHandler(),
} satisfies ExportedHandler;
