import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CheckResult, checkUrl, classifyCode, describeResult, HttpRequest, isFresh, mapPool, Requester, updateCache, withTimeout } from '../src/check';

const DAY = 86_400_000;
const NOW = 1_000 * DAY;
const clock = () => NOW;

/** A requester that answers from a table of "METHOD url" to a status code, or throws for "error". */
function fakeRequester(answers: Record<string, number | 'error' | 'hang'>, log: HttpRequest[] = []): Requester {
	return async (request) => {
		log.push(request);
		const answer = answers[`${request.method} ${request.url}`] ?? answers[request.url];
		if (answer === 'error' || answer === undefined) throw new Error('getaddrinfo ENOTFOUND');
		if (answer === 'hang') return new Promise(() => undefined);
		return { status: answer, text: '' };
	};
}

test('classifies status codes', () => {
	assert.equal(classifyCode(200), 'ok');
	assert.equal(classifyCode(301), 'ok');
	assert.equal(classifyCode(404), 'notFound');
	assert.equal(classifyCode(410), 'notFound');
	assert.equal(classifyCode(503), 'serverError');
	assert.equal(classifyCode(403), 'unverified');
	assert.equal(classifyCode(429), 'unverified');
});

test('a working HEAD answer is enough', async () => {
	const log: HttpRequest[] = [];
	const result = await checkUrl(fakeRequester({ 'HEAD https://a.com': 200 }, log), 'https://a.com', 1000, clock);
	assert.deepEqual(result, { status: 'ok', code: 200, error: null, checkedAt: NOW });
	assert.deepEqual(log.map((r) => r.method), ['HEAD']);
});

test('a failed HEAD is tried again with GET, and the GET answer counts', async () => {
	const ok = await checkUrl(fakeRequester({ 'HEAD https://a.com': 405, 'GET https://a.com': 200 }), 'https://a.com', 1000, clock);
	assert.equal(ok.status, 'ok');
	const gone = await checkUrl(fakeRequester({ 'HEAD https://b.com': 404, 'GET https://b.com': 404 }), 'https://b.com', 1000, clock);
	assert.deepEqual([gone.status, gone.code], ['notFound', 404]);
	const viaGet = await checkUrl(fakeRequester({ 'HEAD https://c.com': 'error', 'GET https://c.com': 200 }), 'https://c.com', 1000, clock);
	assert.equal(viaGet.status, 'ok');
});

test('no answer at all is unreachable, with the reason', async () => {
	const result = await checkUrl(fakeRequester({}), 'https://gone.com', 1000, clock);
	assert.deepEqual(result, { status: 'unreachable', code: null, error: 'getaddrinfo ENOTFOUND', checkedAt: NOW });
	assert.equal(describeResult(result), 'No answer: getaddrinfo ENOTFOUND');
});

test('a request that never answers times out', async () => {
	const result = await checkUrl(fakeRequester({ 'https://slow.com': 'hang' }), 'https://slow.com', 20, clock);
	assert.deepEqual([result.status, result.error], ['unreachable', 'timed out after 0.02 s']);
	assert.equal(await withTimeout(Promise.resolve(5), 20), 5);
});

test('mapPool keeps order, respects the limit and stops starting new items when asked', async () => {
	const running = { now: 0, max: 0 };
	const task = async (n: number) => {
		running.now += 1;
		running.max = Math.max(running.max, running.now);
		await new Promise((resolve) => setTimeout(resolve, 5));
		running.now -= 1;
		return n * 2;
	};
	assert.deepEqual(await mapPool([1, 2, 3, 4, 5], 2, task), [2, 4, 6, 8, 10]);
	assert.equal(running.max, 2);

	const started: number[] = [];
	const stopping = await mapPool([1, 2, 3, 4], 1, async (n) => (started.push(n), n), () => started.length >= 2);
	assert.deepEqual(stopping, [1, 2, null, null]);
	assert.deepEqual(await mapPool([], 4, task), []);
});

test('only working links are saved, reused while fresh, and dropped when no longer in the vault', () => {
	const ok = { status: 'ok' as const, code: 200, error: null, checkedAt: NOW - DAY };
	const dead = { status: 'notFound' as const, code: 404, error: null, checkedAt: NOW };
	assert.equal(isFresh(ok, 7, NOW), true);
	assert.equal(isFresh({ ...ok, checkedAt: NOW - 8 * DAY }, 7, NOW), false);
	assert.equal(isFresh(dead, 7, NOW), false);
	assert.equal(isFresh(undefined, 7, NOW), false);

	const cache = updateCache({ 'https://old.com': ok, 'https://was-ok.com': ok }, new Map<string, CheckResult>([['https://new.com', ok], ['https://was-ok.com', dead]]));
	assert.deepEqual(Object.keys(cache).sort(), ['https://new.com', 'https://old.com']);
	const pruned = updateCache(cache, new Map(), new Set(['https://new.com']));
	assert.deepEqual(Object.keys(pruned), ['https://new.com']);
});
