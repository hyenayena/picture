export type Source = {mediaType: string; data: Buffer};
export type MakeRequest = {prompt: string; from: readonly Source[]; /** Width to height, like 16:9. */ shape?: string; signal?: AbortSignal};
export type Made = {data: Buffer; mediaType: string; model: string; tokens?: {input: number; output: number}};

/** One service that draws. All are equal: which one draws is said by whoever asks, or set by the user. */
export type Maker = {
	id: string;
	label: string;
	/** Why it cannot draw now, in words for the user; undefined when it can. */
	problem(): Promise<string | undefined>;
	make(req: MakeRequest): Promise<Made>;
};

export const SHAPES = ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3'] as const;
export const LIMITS = {prompt: 8000, sources: 3, sourceBytes: 10 * 1024 * 1024, answerBytes: 60 * 1024 * 1024, ms: 180_000} as const;

const makers = new Map<string, Maker>();

/** Adds one, from this module or another; returns the undo. */
export function registerMaker(m: Maker): () => void {
	if (!/^[a-z][a-z0-9-]{0,29}$/.test(m.id)) throw new Error('A maker\'s id is a short lower-case word');
	if (makers.has(m.id)) throw new Error(`There is a maker ${m.id} already`);
	makers.set(m.id, m);
	return () => {
		if (makers.get(m.id) === m) makers.delete(m.id);
	};
}

export const allMakers = (): Maker[] => [...makers.values()].sort((a, b) => a.id.localeCompare(b.id));
