/** Finding the web links across notes, checking them, and replacing a dead one. */
import type { App, TFile } from 'obsidian';
import { checkUrl, CheckResult, isFresh, mapPool, Requester, ResultCache } from './check';
import { extractLinks, isIgnoredHost, replaceLink } from './extract';

export interface Occurrence {
	path: string;
	/** 1-based line number. */
	line: number;
}

export interface ScanOptions {
	/** Domains to leave out, lowercase. Subdomains are left out too. */
	ignoredDomains: readonly string[];
	/** Exact URLs to leave out. */
	ignoredUrls: readonly string[];
}

export interface CheckOptions {
	concurrency: number;
	timeoutMs: number;
	recheckDays: number;
}

/** Every web link in the files, grouped by URL, with where each one appears. */
export async function collectOccurrences(app: App, files: readonly TFile[], options: ScanOptions): Promise<Map<string, Occurrence[]>> {
	const ignoredUrls = new Set(options.ignoredUrls);
	const perFile = await Promise.all(
		files.map(async (file) => {
			const text = await app.vault.cachedRead(file);
			return extractLinks(text)
				.filter((link) => !ignoredUrls.has(link.url) && !isIgnoredHost(link.url, options.ignoredDomains))
				.map((link) => ({ url: link.url, occurrence: { path: file.path, line: link.line } }));
		}),
	);
	return perFile.flat().reduce((byUrl, { url, occurrence }) => {
		const known = byUrl.get(url) ?? [];
		return new Map(byUrl).set(url, [...known, occurrence]);
	}, new Map<string, Occurrence[]>());
}

export interface CheckProgress {
	done: number;
	total: number;
}

/**
 * Check every URL, reusing saved results that are still fresh. Each URL is checked once, however many
 * notes link to it. Returns the results of the URLs that were reached before `shouldStop` returned true.
 */
export async function checkAll(
	request: Requester,
	urls: readonly string[],
	cache: ResultCache,
	options: CheckOptions,
	onProgress: (progress: CheckProgress) => void = () => undefined,
	shouldStop: () => boolean = () => false,
	now: () => number = Date.now,
): Promise<Map<string, CheckResult>> {
	const startedAt = now();
	const fresh = urls.filter((url) => isFresh(cache[url], options.recheckDays, startedAt));
	const stale = urls.filter((url) => !isFresh(cache[url], options.recheckDays, startedAt));
	const progress = { done: fresh.length };
	onProgress({ done: progress.done, total: urls.length });

	const checked = await mapPool(
		stale,
		options.concurrency,
		async (url) => {
			const result = await checkUrl(request, url, options.timeoutMs, now);
			progress.done = progress.done + 1;
			onProgress({ done: progress.done, total: urls.length });
			return [url, result] as const;
		},
		shouldStop,
	);

	const reused = fresh.map((url) => [url, cache[url]] as const);
	const finished = checked.filter((entry): entry is readonly [string, CheckResult] => entry !== null);
	return new Map([...reused, ...finished]);
}

export interface ReplaceResult {
	links: number;
	files: number;
}

/**
 * Replace the link `from` with `to` in each of the files. Each file is changed in one step with
 * vault.process, which reads the current text first, so edits made since the scan are kept.
 */
export async function replaceInFiles(app: App, paths: readonly string[], from: string, to: string): Promise<ReplaceResult> {
	const counts = await Promise.all(
		Array.from(new Set(paths)).map(async (path) => {
			const file = app.vault.getFileByPath(path);
			if (file === null) return 0;
			const box = { count: 0 };
			await app.vault.process(file, (text) => {
				const result = replaceLink(text, from, to);
				box.count = result.count;
				return result.text;
			});
			return box.count;
		}),
	);
	return { links: counts.reduce((sum, n) => sum + n, 0), files: counts.filter((n) => n > 0).length };
}
