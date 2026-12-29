import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {writeFileAtomic} from './deps/host.js';

/** Which maker draws when nobody names one; nothing until the user says. */
export const createSettings = (dir: string) => {
	const file = path.join(dir, 'picture.json');
	return {
		maker: async (): Promise<string | undefined> => {
			try {
				const v = (JSON.parse(await readFile(file, 'utf8')) as {maker?: unknown}).maker;
				return typeof v === 'string' ? v : undefined;
			} catch (err) {
				if ((err as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
				throw err;
			}
		},
		setMaker: (maker: string | undefined): Promise<void> => writeFileAtomic(file, `${JSON.stringify({maker})}\n`),
	};
};
export type Settings = ReturnType<typeof createSettings>;
