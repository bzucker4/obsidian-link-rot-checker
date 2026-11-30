/** Looking up an archived copy of a dead page in the Internet Archive's Wayback Machine. */
import type { Requester } from './check';

export interface Snapshot {
	/** The archived copy, always on https://web.archive.org/. */
	url: string;
	/** When it was archived, as YYYY-MM-DD. */
	date: string;
}

const AVAILABILITY_API = 'https://archive.org/wayback/available?url=';

// A Wayback Machine address: matches "https://web.archive.org/web/2020/https://a.com" and "http://archive.org/x", rejects "https://archive.org.evil.com/".
// https://regex101.com/?regex=%5Ehttps%3F%3A%5C%2F%5C%2F(%3F%3Aweb%5C.)%3Farchive%5C.org%5C%2F&testString=https%3A%2F%2Fweb.archive.org%2Fweb%2F2020%2Fhttps%3A%2F%2Fa.com
const WAYBACK = /^https?:\/\/(?:web\.)?archive\.org\//;
// A Wayback timestamp's date part: matches "20130919" in "20130919044612", rejects "2013-09".
// https://regex101.com/?regex=%5E(%5Cd%7B4%7D)(%5Cd%7B2%7D)(%5Cd%7B2%7D)&testString=20130919044612
const TIMESTAMP_DATE = /^(\d{4})(\d{2})(\d{2})/;
// The http scheme at the start of a URL: matches "http://" in "http://web.archive.org/", rejects "https://".
// https://regex101.com/?regex=%5Ehttp%3A%5C%2F%5C%2F&testString=http%3A%2F%2Fweb.archive.org%2F
const HTTP_SCHEME = /^http:\/\//;

const HTTP_OK = 200;

/** Whether a link already points into the Wayback Machine, so there is no point looking for an archived copy. */
export const isArchiveUrl = (url: string) => WAYBACK.test(url);

export const availabilityUrl = (url: string) => AVAILABILITY_API + encodeURIComponent(url);

interface AvailabilityAnswer {
	archived_snapshots?: { closest?: { available?: boolean; url?: unknown; timestamp?: unknown; status?: unknown } };
}

/** Read the Wayback Machine's answer. Only an available snapshot of a page that loaded (status 200) counts. */
export function parseAvailability(body: string): Snapshot | null {
	try {
		const closest = (JSON.parse(body) as AvailabilityAnswer).archived_snapshots?.closest;
		if (!closest?.available || typeof closest.url !== 'string' || !WAYBACK.test(closest.url)) return null;
		const status = typeof closest.status === 'string' || typeof closest.status === 'number' ? String(closest.status) : null;
		if (status !== null && status !== String(HTTP_OK)) return null;
		const date = typeof closest.timestamp === 'string' ? TIMESTAMP_DATE.exec(closest.timestamp) : null;
		return {
			url: closest.url.replace(HTTP_SCHEME, 'https://'),
			date: date === null ? 'unknown date' : `${date[1]}-${date[2]}-${date[3]}`,
		};
	} catch {
		return null;
	}
}

/** Ask the Wayback Machine for its closest copy of `url`. Null when there is none or the lookup failed. */
export async function findSnapshot(request: Requester, url: string): Promise<Snapshot | null> {
	try {
		const response = await request({ url: availabilityUrl(url), method: 'GET' });
		return response.status === HTTP_OK ? parseAvailability(response.text) : null;
	} catch {
		return null;
	}
}
