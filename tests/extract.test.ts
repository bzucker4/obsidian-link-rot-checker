import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractLinks, isIgnoredHost, replaceLink, splitList, trimUrl } from '../src/extract';

const urls = (text: string) => extractLinks(text).map((link) => `${link.line}:${link.url}`);

test('finds markdown links, images, autolinks, bare URLs, HTML attributes and frontmatter values', () => {
	const note = [
		'---',
		'source: "https://src.example.net/a"',
		'---',
		'Read [the docs](https://docs.a.com/guide "Guide") and ![chart](https://img.a.com/c.png).',
		'Bare https://bare.a.com/x, then <https://auto.a.com/y>.',
		'<a href="https://html.a.com/z">z</a>',
		'Table | https://table.a.com |',
	].join('\n');
	assert.deepEqual(urls(note), [
		'2:https://src.example.net/a',
		'4:https://docs.a.com/guide',
		'4:https://img.a.com/c.png',
		'5:https://bare.a.com/x',
		'5:https://auto.a.com/y',
		'6:https://html.a.com/z',
		'7:https://table.a.com',
	]);
});

test('skips links in fenced code, inline code and comments', () => {
	const note = ['```', 'https://fenced.a.com', '```', 'Use `https://inline.a.com` here', '%% https://comment.a.com', 'still comment %%', '~~~~', 'https://tilde.a.com', '```', 'still in tilde fence', '~~~~', 'https://after.a.com'].join('\n');
	assert.deepEqual(urls(note), ['12:https://after.a.com']);
});

test('trims sentence punctuation and unbalanced brackets but keeps brackets that belong to the URL', () => {
	assert.equal(trimUrl('https://a.com/x).'), 'https://a.com/x');
	assert.equal(trimUrl('https://a.com/x**'), 'https://a.com/x');
	assert.equal(trimUrl('https://en.wikipedia.org/wiki/Foo_(bar)'), 'https://en.wikipedia.org/wiki/Foo_(bar)');
	assert.deepEqual(urls('[Foo](https://en.wikipedia.org/wiki/Foo_(bar))'), ['1:https://en.wikipedia.org/wiki/Foo_(bar)']);
	assert.deepEqual(urls('[https://a.com](https://a.com)'), ['1:https://a.com', '1:https://a.com']);
});

test('ignores schemes other than http and https, and bare schemes', () => {
	assert.deepEqual(urls('ftp://a.com obsidian://open?x mailto:a@b.com https:// http:/a'), []);
});

test('replaces only the exact link, not longer URLs that start the same, and not inside code', () => {
	const note = 'A https://a.com/x and [b](https://a.com/x) but not https://a.com/xyz or `https://a.com/x`.';
	const result = replaceLink(note, 'https://a.com/x', 'https://web.archive.org/web/2020/https://a.com/x');
	assert.equal(result.count, 2);
	assert.equal(result.text, 'A https://web.archive.org/web/2020/https://a.com/x and [b](https://web.archive.org/web/2020/https://a.com/x) but not https://a.com/xyz or `https://a.com/x`.');
});

test('matches ignored domains and their subdomains only', () => {
	const domains = splitList('Example.com,\n localhost ');
	assert.deepEqual(domains, ['example.com', 'localhost']);
	assert.equal(isIgnoredHost('https://www.example.com/a', domains), true);
	assert.equal(isIgnoredHost('http://localhost:3000/', domains), true);
	assert.equal(isIgnoredHost('https://notexample.com/', domains), false);
	assert.equal(isIgnoredHost('https://%zz', domains), false);
});
