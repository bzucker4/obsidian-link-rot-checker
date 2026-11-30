import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Requester } from '../src/check';
import { formatReportSummary } from '../src/report-summary';
import { checkAll } from '../src/scan';

const options = { concurrency: 1, timeoutMs: 1000, recheckDays: 7 };

test('a scan with only blocked responses reports unverified links', async () => {
	const urls = ['https://blocked.test/403', 'https://blocked.test/429'];
	const request: Requester = async ({ url }) => ({ status: Number(url.slice(-3)), text: '' });
	const results = await checkAll(request, urls, {}, options);
	assert.equal(formatReportSummary(results, urls.length, 1),
		'2 links in 1 note. 0 working, 0 broken, 2 unverified, 0 unchecked.');
});

test('a completed mixed scan counts working, broken and unverified links separately', async () => {
	const urls = ['https://site.test/200', 'https://site.test/404', 'https://site.test/503', 'https://site.test/401', 'https://offline.test'];
	const request: Requester = async ({ url }) => {
		if (url === 'https://offline.test') throw new Error('offline');
		return { status: Number(url.slice(-3)), text: '' };
	};
	const results = await checkAll(request, urls, {}, options);
	assert.equal(formatReportSummary(results, urls.length, 2),
		'5 links in 2 notes. 1 working, 3 broken, 1 unverified, 0 unchecked.');
});

test('an interrupted scan reports unchecked links even when every completed check works', async () => {
	const urls = ['https://first.test', 'https://second.test', 'https://third.test'];
	const request: Requester = async () => ({ status: 200, text: '' });
	const progress = { done: 0 };
	const results = await checkAll(
		request,
		urls,
		{},
		options,
		({ done }) => { progress.done = done; },
		() => progress.done >= 1,
	);
	assert.equal(formatReportSummary(results, urls.length, 1),
		'3 links in 1 note. 1 working, 0 broken, 0 unverified, 2 unchecked. Scan stopped early.');
});

test('a scan stopped before any results reports all links as unchecked', async () => {
	const urls = ['https://first.test'];
	const request: Requester = async () => assert.fail('A stopped scan should not start a request');
	const results = await checkAll(request, urls, {}, options, undefined, () => true);
	assert.equal(formatReportSummary(results, urls.length, 1),
		'1 link in 1 note. 0 working, 0 broken, 0 unverified, 1 unchecked. Scan stopped early.');
});

test('a completed scan reports success when all links work, including cached results', async () => {
	const urls = ['https://cached.test', 'https://working.test'];
	const cache = { 'https://cached.test': { status: 'ok' as const, code: 200, error: null, checkedAt: 1 } };
	const request: Requester = async ({ url }) => {
		assert.equal(url, 'https://working.test');
		return { status: 200, text: '' };
	};
	const results = await checkAll(request, urls, cache, options, undefined, undefined, () => 2);
	assert.equal(formatReportSummary(results, urls.length, 1), 'All 2 links work.');
});

test('a completed scan with one working link reports singular success', async () => {
	const urls = ['https://working.test'];
	const request: Requester = async () => ({ status: 200, text: '' });
	const results = await checkAll(request, urls, {}, options);
	assert.equal(formatReportSummary(results, urls.length, 1), 'The link works.');
});
