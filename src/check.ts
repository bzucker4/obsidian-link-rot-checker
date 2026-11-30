/** Checking whether a web link still works. No Obsidian APIs: the HTTP request is passed in, so tests can fake it. */

/**
 * ok: the page loads. notFound: 404 or 410, the page is gone. serverError: 5xx.
 * unreachable: no answer at all (the domain is gone, the connection failed or it timed out).
 * unverified: the site answered but would not show the page (login needed, bot blocking, rate limit, other 4xx).
 */
export type LinkStatus = 'ok' | 'notFound' | 'serverError' | 'unreachable' | 'unverified';

export interface CheckResult {
	status: LinkStatus;
	/** The HTTP status code, or null when there was no answer. */
	code: number | null;
	/** A short reason when there was no answer, such as "timed out". */
	error: string | null;
	/** When the check finished, in milliseconds since 1970. */
	checkedAt: number;
}

export interface HttpRequest {
	url: string;
	method: 'HEAD' | 'GET';
}

export interface HttpResponse {
	status: number;
	text: string;
}

/** Sends one request and resolves with any status code; rejects only when there is no answer. */
export type Requester = (request: HttpRequest) => Promise<HttpResponse>;

/** Saved results of earlier checks, by URL. */
export type ResultCache = Record<string, CheckResult>;

const HTTP_OK_MIN = 200;
const HTTP_REDIRECT_MAX = 399;
const HTTP_CLIENT_ERROR_MIN = 400;
const HTTP_NOT_FOUND = 404;
const HTTP_GONE = 410;
const HTTP_SERVER_ERROR_MIN = 500;
const HTTP_SERVER_ERROR_MAX = 599;
const MS_PER_DAY = 86_400_000;
const MS_PER_SECOND = 1000;

export const PROBLEM_STATUSES: readonly LinkStatus[] = ['notFound', 'unreachable', 'serverError'];

/** What a status code means for the link. */
export function classifyCode(code: number): LinkStatus {
	if (code >= HTTP_OK_MIN && code <= HTTP_REDIRECT_MAX) return 'ok';
	if (code === HTTP_NOT_FOUND || code === HTTP_GONE) return 'notFound';
	if (code >= HTTP_SERVER_ERROR_MIN && code <= HTTP_SERVER_ERROR_MAX) return 'serverError';
	return 'unverified';
}

class TimeoutError extends Error {}

/** Resolve or reject like `promise`, or reject with a TimeoutError after `ms`. The timer is always cleared. */
export async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const timeout = new Promise<never>((_, reject) => {
		timer = setTimeout(() => reject(new TimeoutError(`timed out after ${ms / MS_PER_SECOND} s`)), ms);
	});
	try {
		return await Promise.race([promise, timeout]);
	} finally {
		clearTimeout(timer);
	}
}

const describeError = (error: unknown) => (error instanceof Error ? error.message : String(error)) || 'no answer';

type Attempt = { code: number } | { error: string };

async function attempt(request: Requester, url: string, method: HttpRequest['method'], timeoutMs: number): Promise<Attempt> {
	try {
		const response = await withTimeout(request({ url, method }), timeoutMs);
		return { code: response.status };
	} catch (error) {
		return { error: describeError(error) };
	}
}

/**
 * Check one URL. A HEAD request comes first because it is cheap. Many servers answer HEAD wrongly
 * (405, 403, even 404), so anything but success is tried again with GET, and the GET answer counts.
 */
export async function checkUrl(request: Requester, url: string, timeoutMs: number, now: () => number = Date.now): Promise<CheckResult> {
	const head = await attempt(request, url, 'HEAD', timeoutMs);
	const headOk = 'code' in head && classifyCode(head.code) === 'ok';
	const final = headOk ? head : await attempt(request, url, 'GET', timeoutMs);
	return 'code' in final
		? { status: classifyCode(final.code), code: final.code, error: null, checkedAt: now() }
		: { status: 'unreachable', code: null, error: final.error, checkedAt: now() };
}

/**
 * Run `task` on every item with at most `limit` running at once, keeping the order of results.
 * Stops starting new items once `shouldStop` returns true; items not started get null.
 */
export async function mapPool<T, R>(
	items: readonly T[],
	limit: number,
	task: (item: T) => Promise<R>,
	shouldStop: () => boolean = () => false,
): Promise<(R | null)[]> {
	const results: (R | null)[] = items.map(() => null);
	const state = { next: 0 };
	const worker = async (): Promise<void> => {
		if (shouldStop() || state.next >= items.length) return;
		const index = state.next;
		state.next = index + 1;
		results[index] = await task(items[index]);
		return worker();
	};
	const workers = Math.max(1, Math.min(limit, items.length));
	await Promise.all(Array.from({ length: workers }, () => worker()));
	return results;
}

/** Whether a saved result can be reused. Only working links are saved; problems are always checked again. */
export function isFresh(result: CheckResult | undefined, recheckDays: number, now: number): result is CheckResult {
	return result !== undefined && result.status === 'ok' && now - result.checkedAt < recheckDays * MS_PER_DAY;
}

/** The cache after a check: working links saved, everything else dropped, and URLs no longer in the vault forgotten when `keep` is given. */
export function updateCache(cache: ResultCache, results: ReadonlyMap<string, CheckResult>, keep?: ReadonlySet<string>): ResultCache {
	const merged = { ...cache, ...Object.fromEntries(results) };
	return Object.fromEntries(Object.entries(merged).filter(([url, result]) => result.status === 'ok' && (keep === undefined || keep.has(url))));
}

/** A short label for a result, such as "Not found (404)". */
export function describeResult(result: CheckResult): string {
	const code = result.code === null ? '' : ` (${result.code})`;
	const labels: Record<LinkStatus, string> = {
		ok: 'Works',
		notFound: 'Not found',
		serverError: 'Server error',
		unreachable: `No answer${result.error ? `: ${result.error}` : ''}`,
		unverified: result.code !== null && result.code >= HTTP_CLIENT_ERROR_MIN ? 'Blocked or needs sign-in' : 'Unexpected answer',
	};
	return labels[result.status] + code;
}
