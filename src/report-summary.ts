import { PROBLEM_STATUSES } from './check';
import type { CheckResult } from './check';

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export function formatReportSummary(
	results: ReadonlyMap<string, CheckResult>,
	totalLinks: number,
	noteCount: number,
): string {
	let working = 0;
	let broken = 0;
	let unverified = 0;
	for (const { status } of results.values()) {
		if (status === 'ok') working++;
		else if (status === 'unverified') unverified++;
		else if (PROBLEM_STATUSES.includes(status)) broken++;
	}

	const unchecked = totalLinks - results.size;
	if (totalLinks > 0 && working === totalLinks) {
		return working === 1 ? 'The link works.' : `All ${working} links work.`;
	}

	const stopped = unchecked > 0 ? ' Scan stopped early.' : '';
	return `${plural(totalLinks, 'link')} in ${plural(noteCount, 'note')}. ${working} working, ${broken} broken, ${unverified} unverified, ${unchecked} unchecked.${stopped}`;
}
