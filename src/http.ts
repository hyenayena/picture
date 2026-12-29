import {LIMITS, type Source} from './maker.js';

export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

/** An error in words for the user. */
export class PictureError extends Error {}

export const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
export const list = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter(isObject) : []);
export const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.round(v) : 0);
export const dataUrl = (s: Source): string => `data:${s.mediaType};base64,${s.data.toString('base64')}`;

async function readBody(res: Response): Promise<string> {
	const parts: Uint8Array[] = [];
	let size = 0;
	for await (const part of res.body ?? []) {
		size += part.length;
		if (size > LIMITS.answerBytes) throw new PictureError('The answer is too large');
		parts.push(part);
	}
	return Buffer.concat(parts).toString('utf8');
}

/** What the service itself says is wrong; never the request, which holds the key. */
const reason = (body: string): string => {
	try {
		const e = (JSON.parse(body) as {error?: unknown}).error;
		const words = typeof e === 'string' ? e : isObject(e) && typeof e['message'] === 'string' ? e['message'] : '';
		return words ? `: ${words.slice(0, 300)}` : '';
	} catch {
		// quiet: no reason in it; the status tells enough
		return '';
	}
};

export async function post(o: {name: string; url: string; headers: Record<string, string>; body: unknown; fetcher: Fetch; signal?: AbortSignal | undefined}): Promise<Record<string, unknown>> {
	const limit = AbortSignal.timeout(LIMITS.ms);
	let res: Response;
	let body: string;
	try {
		res = await o.fetcher(o.url, {method: 'POST', redirect: 'error', headers: {'content-type': 'application/json', ...o.headers}, body: JSON.stringify(o.body), signal: o.signal ? AbortSignal.any([o.signal, limit]) : limit});
		body = await readBody(res);
	} catch (err) {
		if (err instanceof PictureError) throw err;
		if (o.signal?.aborted) throw new PictureError('Stopped');
		throw new PictureError(limit.aborted ? `${o.name} did not answer in ${LIMITS.ms / 1000} s` : `${o.name} cannot be reached`);
	}
	if (!res.ok) throw new PictureError(`${o.name} ${res.status === 401 || res.status === 403 ? 'refused the key' : res.status === 429 ? 'says its limit is used up' : `answered ${res.status}`}${reason(body)}`);
	try {
		const v: unknown = JSON.parse(body);
		if (isObject(v)) return v;
	} catch {
		// quiet: told below
	}
	throw new PictureError(`${o.name} gave an answer that cannot be read`);
}
