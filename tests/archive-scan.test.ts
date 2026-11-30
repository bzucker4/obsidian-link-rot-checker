import { test } from 'node:test';
import assert from 'node:assert/strict';
import { availabilityUrl, findSnapshot, isArchiveUrl, parseAvailability } from '../src/archive';
import type { Requester } from '../src/check';
import { checkAll, collectOccurrences, replaceInFiles } from '../src/scan';
import { fakeVault } from './setup/fake-vault';

const answer = (closest: object) => JSON.stringify({ url: 'a', archived_snapshots: { closest } });

test('reads the Wayback Machine answer and upgrades the copy to https', () => {
	assert.deepEqual(parseAvailability(answer({ status: '200', available: true, url: 'http://web.archive.org/web/20130919044612/http://a.com/', timestamp: '20130919044612' })), {
		url: 'https://web.archive.org/web/20130919044612/http://a.com/',
		date: '2013-09-19',
	});
	assert.equal(parseAvailability(answer({ status: '404', available: true, url: 'http://web.archive.org/web/1/x', timestamp: '1' })), null);
	assert.equal(parseAvailability(answer({ available: true, url: 'https://archive.org.evil.com/x' })), null);
	assert.equal(parseAvailability(JSON.stringify({ archived_snapshots: {} })), null);
	assert.equal(parseAvailability('not json'), null);
	assert.equal(isArchiveUrl('https://web.archive.org/web/2020/https://a.com'), true);
	assert.equal(isArchiveUrl('https://a.com'), false);
	assert.equal(availabilityUrl('https://a.com/?q=1&r=2'), 'https://archive.org/wayback/available?url=https%3A%2F%2Fa.com%2F%3Fq%3D1%26r%3D2');
});

test('findSnapshot returns null when the lookup fails', async () => {
	const failing: Requester = async () => {
		throw new Error('offline');
	};
	assert.equal(await findSnapshot(failing, 'https://a.com'), null);
	const ok: Requester = async () => ({ status: 200, text: answer({ status: '200', available: true, url: 'https://web.archive.org/web/20200101000000/https://a.com', timestamp: '20200101000000' }) });
	assert.deepEqual(await findSnapshot(ok, 'https://a.com'), { url: 'https://web.archive.org/web/20200101000000/https://a.com', date: '2020-01-01' });
});

test('collects links across notes, grouped by URL, leaving out ignored domains and links', async () => {
	const { app, files } = fakeVault({
		'a.md': 'See https://dead.com/page and https://ok.com\nhttp://localhost:8080/x',
		'b/c.md': 'Again [dead](https://dead.com/page) and https://ignored.com/y',
	});
	const found = await collectOccurrences(app, files, { ignoredDomains: ['localhost'], ignoredUrls: ['https://ignored.com/y'] });
	assert.deepEqual(Object.fromEntries(found), {
		'https://dead.com/page': [
			{ path: 'a.md', line: 1 },
			{ path: 'b/c.md', line: 1 },
		],
		'https://ok.com': [{ path: 'a.md', line: 1 }],
	});
});

test('checkAll checks each URL once and reuses fresh saved results', async () => {
	const asked: string[] = [];
	const request: Requester = async ({ url, method }) => {
		asked.push(`${method} ${url}`);
		return { status: url.includes('dead') ? 404 : 200, text: '' };
	};
	const now = () => 10_000_000;
	const cache = { 'https://cached.com': { status: 'ok' as const, code: 200, error: null, checkedAt: 9_999_000 } };
	const progress: string[] = [];
	const results = await checkAll(request, ['https://cached.com', 'https://dead.com', 'https://ok.com'], cache, { concurrency: 2, timeoutMs: 1000, recheckDays: 7 }, ({ done, total }) => progress.push(`${done}/${total}`), () => false, now);
	assert.deepEqual(asked.sort(), ['GET https://dead.com', 'HEAD https://dead.com', 'HEAD https://ok.com']);
	assert.deepEqual(Object.fromEntries(Array.from(results, ([url, r]) => [url, r.status])), { 'https://cached.com': 'ok', 'https://dead.com': 'notFound', 'https://ok.com': 'ok' });
	assert.deepEqual(progress, ['1/3', '2/3', '3/3']);
});

test('replaceInFiles changes each note once and reports what it changed', async () => {
	const { app, contents } = fakeVault({
		'a.md': 'One https://dead.com/p and two [x](https://dead.com/p)',
		'b.md': 'Nothing here but https://dead.com/page2',
	});
	const done = await replaceInFiles(app, ['a.md', 'a.md', 'b.md', 'gone.md'], 'https://dead.com/p', 'https://web.archive.org/web/1/https://dead.com/p');
	assert.deepEqual(done, { links: 2, files: 1 });
	assert.equal(contents['a.md'], 'One https://web.archive.org/web/1/https://dead.com/p and two [x](https://web.archive.org/web/1/https://dead.com/p)');
	assert.equal(contents['b.md'], 'Nothing here but https://dead.com/page2');
});
