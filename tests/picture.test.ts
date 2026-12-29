import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test, type TestContext} from 'node:test';
import type {CommandContext, Logger} from '../../../src/api.js';
import {createCommand, parseMake, pick} from '../src/commands.js';
import type {WorkPlace} from '../src/deps/chat.js';
import {checkCommandDocs} from '../src/deps/core.js';
import {configureFiles, type SharedFile} from '../src/deps/files.js';
import {noopLog} from '../src/deps/host.js';
import {PictureError, type Fetch} from '../src/http.js';
import {registerMaker, type Maker, type MakeRequest} from '../src/maker.js';
import {geminiMaker, grokMaker} from '../src/makers.js';
import {createSettings} from '../src/settings.js';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const maker = (id: string, o: {problem?: string; got?: MakeRequest[]; data?: Buffer} = {}): Maker => ({
	id,
	label: id,
	problem: async () => o.problem,
	make: async req => (o.got?.push(req), {data: o.data ?? PNG, mediaType: 'image/png', model: 'm', tokens: {input: 1, output: 2}}),
});

function setup(t: TestContext, makers: Maker[], self?: string) {
	const dir = mkdtempSync(path.join(tmpdir(), 'picture-'));
	const kept: SharedFile[] = [];
	const files = {
		list: () => kept,
		get: async (id: string) => kept.find(f => f.id === id),
		put: async (bytes: Buffer, name: string, from: string): Promise<SharedFile> => {
			const f = {id: `f${kept.length + 1}`, name, path: path.join(dir, `f${kept.length + 1}-${name}`), size: bytes.length, from, at: 0};
			writeFileSync(f.path, bytes);
			kept.push(f);
			return f;
		},
	};
	for (const off of [configureFiles(files), ...makers.map(registerMaker)]) t.after(off);
	const shown: string[] = [];
	const command = createCommand({settings: createSettings(dir), place: () => ({self, session: 's', show: async (f: {path: string}) => void shown.push(f.path)}) as unknown as WorkPlace, log: noopLog as Logger});
	const run = async (...args: string[]): Promise<string> => {
		const out: string[] = [];
		await command.run(args, {print: (s: string) => void out.push(s)} as unknown as CommandContext);
		return out.join('\n');
	};
	return {files, shown, run, command};
}

test('the command describes itself', t => {
	assert.deepEqual(checkCommandDocs(setup(t, []).command), []);
});

test('a picture lands among the files and in the chat; another starts from it', async t => {
	const got: MakeRequest[] = [];
	const s = setup(t, [maker('a', {got})]);
	assert.match(await s.run('make', 'a', 'cat', '--shape', '16:9'), /^f1 {2}picture\.png {2}drawn by a; the user sees it/);
	assert.deepEqual(readFileSync(s.shown[0]!), PNG);
	await s.run('make', 'a dog', '--from', 'f1');
	assert.equal(got[0]!.prompt, 'a cat');
	assert.equal(got[0]!.shape, '16:9');
	assert.deepEqual(got[1]!.from[0]!.data, PNG);
	await s.files.put(Buffer.from('text'), 'a.txt', 'x');
	await assert.rejects(s.run('make', 'x', '--from', 'f3'), /no picture/);
	await assert.rejects(s.run('make', 'x', '--from', 'f9'), /no file f9/);
});

test('from a subchat the picture is named, not shown', async t => {
	const s = setup(t, [maker('a')], 'sub');
	assert.match(await s.run('make', 'x'), /name its id in your report/);
	assert.deepEqual(s.shown, []);
});

test('nobody who draws is put first', async t => {
	const s = setup(t, [maker('a'), maker('b')]);
	await assert.rejects(s.run('make', 'x'), /Several can draw: a, b/);
	assert.match(await s.run('make', 'x', '--with', 'b'), /drawn by b/);
	await s.run('use', 'a');
	assert.match(await s.run('make', 'x'), /drawn by a/);
	assert.match(await s.run('makers'), /a \(chosen\) {2}ready\nb {2}ready/);
	assert.equal((await pick([maker('a', {problem: 'no key'}), maker('b')], undefined, undefined)).id, 'b');
	await assert.rejects(pick([maker('a', {problem: 'no key'}), maker('b')], 'a', undefined), /no key/);
});

test('what is no picture is not kept', async t => {
	const s = setup(t, [maker('a', {data: Buffer.from('<html>')})]);
	await assert.rejects(s.run('make', 'x'), /no picture/);
	assert.deepEqual(s.files.list(), []);
});

test('the line is checked before anything is sent', () => {
	for (const args of [[], ['--with'], ['x', '--size', '3'], ['x', '--shape', '5:1'], ['x', '--from', 'f1,f2,f3,f4']]) assert.throws(() => parseMake(args));
	assert.equal(parseMake(['--', '--from', 'x']).prompt, '--from x');
});

const answer = (body: unknown, status = 200) => {
	const calls: {url: string; init: RequestInit; body: Record<string, unknown>}[] = [];
	const fetcher: Fetch = async (url, init) => (calls.push({url, init, body: JSON.parse(String(init.body)) as Record<string, unknown>}), new Response(JSON.stringify(body), {status}));
	return {calls, fetcher};
};
const key = async (): Promise<string> => 'secret-key';
const source = {mediaType: 'image/png', data: PNG};

test('Gemini: the request and the answer', async () => {
	const a = answer({candidates: [{content: {parts: [{thought: true, inlineData: {data: 'AAAA'}}, {text: 'here'}, {inlineData: {mimeType: 'image/png', data: PNG.toString('base64')}}]}}], usageMetadata: {promptTokenCount: 5, candidatesTokenCount: 7}});
	const made = await geminiMaker({key, fetcher: a.fetcher}).make({prompt: 'cat', from: [source], shape: '1:1'});
	assert.deepEqual(made.data, PNG);
	assert.deepEqual(made.tokens, {input: 5, output: 7});
	assert.ok(!a.calls[0]!.url.includes('secret-key'));
	assert.equal(JSON.stringify(a.calls[0]!.body).includes('"aspectRatio":"1:1"'), true);
	await assert.rejects(geminiMaker({key, fetcher: answer({candidates: [{content: {parts: [{text: 'I cannot'}]}}]}).fetcher}).make({prompt: 'x', from: []}), /drew nothing: I cannot/);
});

test('Grok: a new picture and a changed one', async () => {
	const a = answer({data: [{b64_json: PNG.toString('base64'), mime_type: 'image/png'}], usage: {input_tokens: 1, output_tokens: 2}});
	const m = grokMaker({key, fetcher: a.fetcher});
	assert.deepEqual((await m.make({prompt: 'x', from: []})).data, PNG);
	await m.make({prompt: 'x', from: [source]});
	assert.match(a.calls[0]!.url, /generations$/);
	assert.match(a.calls[1]!.url, /edits$/);
	assert.match(JSON.stringify(a.calls[1]!.body['image']), /data:image\/png;base64/);
});

test('a refusal is told in words, without the key', async () => {
	const bad = grokMaker({key, fetcher: answer({error: 'no credits'}, 403).fetcher});
	await assert.rejects(bad.make({prompt: 'x', from: []}), (err: unknown) => err instanceof PictureError && /refused the key: no credits/.test(err.message) && !err.message.includes('secret-key'));
	const off = grokMaker({key, fetcher: () => Promise.reject(new Error('secret-key'))});
	await assert.rejects(off.make({prompt: 'x', from: []}), {message: 'Grok cannot be reached'});
});
