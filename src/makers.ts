import {count, dataUrl, isObject, list, PictureError, post, type Fetch} from './http.js';
import type {Maker} from './maker.js';

type Options = {key: () => Promise<string>; fetcher?: Fetch};

const problemOf = async (key: () => Promise<string>): Promise<string | undefined> => {
	try {
		await key();
		return undefined;
	} catch (err) {
		return err instanceof PictureError ? err.message : 'The key cannot be read';
	}
};

/** Google's Gemini API. */
export function geminiMaker({key, fetcher = fetch}: Options): Maker {
	const model = 'gemini-3.1-flash-image';
	return {
		id: 'gemini',
		label: 'Gemini',
		problem: () => problemOf(key),
		make: async ({prompt, from, shape, signal}) => {
			const res = await post({
				name: 'Gemini',
				url: `https://generativelanguage.googleapis.com/v1/models/${model}:generateContent`,
				headers: {'x-goog-api-key': await key()},
				body: {
					contents: [{role: 'user', parts: [{text: prompt}, ...from.map(s => ({inline_data: {mime_type: s.mediaType, data: s.data.toString('base64')}}))]}],
					...(shape && {generationConfig: {responseFormat: {image: {aspectRatio: shape}}}}),
				},
				fetcher,
				signal,
			});
			const content = list(res['candidates'])[0]?.['content'];
			const parts = list(isObject(content) ? content['parts'] : undefined).filter(p => p['thought'] !== true);
			for (const p of parts) {
				const d = p['inlineData'];
				if (isObject(d) && typeof d['data'] === 'string') {
					const u = isObject(res['usageMetadata']) ? res['usageMetadata'] : undefined;
					return {data: Buffer.from(d['data'], 'base64'), mediaType: String(d['mimeType'] ?? ''), model, ...(u && {tokens: {input: count(u['promptTokenCount']), output: count(u['candidatesTokenCount']) + count(u['thoughtsTokenCount'])}})};
				}
			}
			const words = parts.map(p => p['text']).filter(t => typeof t === 'string').join(' ').slice(0, 300);
			throw new PictureError(`Gemini drew nothing${words ? `: ${words}` : ''}`);
		},
	};
}

/** xAI's Grok API. */
export function grokMaker({key, fetcher = fetch}: Options): Maker {
	const model = 'grok-imagine-image-2.0';
	return {
		id: 'grok',
		label: 'Grok',
		problem: () => problemOf(key),
		make: async ({prompt, from, shape, signal}) => {
			const images = from.map(s => ({url: dataUrl(s)}));
			const res = await post({
				name: 'Grok',
				url: `https://api.grok.com/v1/images/${images.length > 0 ? 'edits' : 'generations'}`,
				headers: {authorization: `Bearer ${await key()}`},
				body: {model, prompt, response_format: 'b64_json', ...(shape && {aspect_ratio: shape}), ...(images.length === 1 && {image: images[0]}), ...(images.length > 1 && {images})},
				fetcher,
				signal,
			});
			const one = list(res['data'])[0];
			if (typeof one?.['b64_json'] !== 'string') throw new PictureError('Grok drew nothing');
			const u = isObject(res['usage']) ? res['usage'] : undefined;
			return {data: Buffer.from(one['b64_json'], 'base64'), mediaType: String(one['mime_type'] ?? ''), model, ...(u && {tokens: {input: count(u['input_tokens']), output: count(u['output_tokens'])}})};
		},
	};
}
