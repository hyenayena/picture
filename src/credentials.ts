import type {Credentials, Logger} from '../../../src/api.js';
import {PictureError} from './http.js';

const known = new Set<string>();

/** The first usable key of a kind in the account module; asked at each use, so a changed key or grant counts at once. */
export async function keyOf(kind: string, name: string, credentials: Credentials | undefined, log: Logger): Promise<string> {
	const none = `${name} needs an API key: account add <name> --kind ${kind}, then account secret <name> key and account grant picture`;
	if (!credentials?.available()) throw new PictureError(none);
	try {
		for (const a of await credentials.list(kind)) {
			if (a.disabled || a.missing.length > 0) continue;
			const value = await credentials.read(a.name, 'key');
			if (!value) continue;
			if (!known.has(value)) {
				known.add(value);
				log.addRedactor(text => text.split(value).join(`[${kind}]`));
			}
			return value;
		}
	} catch (err) {
		if ((err as {code?: unknown} | null)?.code === 'CREDENTIAL_ACCESS') throw new PictureError(`picture may not use the ${name} key yet. Allow it (only you can): account grant picture`);
		throw err;
	}
	throw new PictureError(none);
}
