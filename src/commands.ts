import type {Command, CommandContext, Logger} from '../../../src/api.js';
import {imageTypeOf, noteUsage, usageRefusal, type WorkPlace} from './deps/chat.js';
import {commandError, sanitizeText} from './deps/core.js';
import {readPlain, readShared, sharedFiles} from './deps/files.js';
import {PictureError} from './http.js';
import {allMakers, LIMITS, SHAPES, type Maker, type Source} from './maker.js';
import type {Settings} from './settings.js';

export type CommandDeps = {settings: Settings; place: (ctx: CommandContext) => WorkPlace; log: Logger};

const MAKE = 'picture make <prompt> [--from <files>] [--with <maker>] [--shape <shape>]';
const plain = (s: string, max = 300): string => sanitizeText(s, max);
const failed = (text: string): Error => commandError('failed', text);

export function parseMake(args: readonly string[]): {prompt: string; from: string[]; maker?: string; shape?: string} {
	const words: string[] = [];
	const flags: Record<string, string> = {};
	for (let i = 0; i < args.length; i++) {
		const a = args[i]!;
		if (a === '--') {
			words.push(...args.slice(i + 1));
			break;
		}
		if (!a.startsWith('--')) words.push(a);
		else {
			const value = args[++i];
			if (!['--from', '--with', '--shape'].includes(a) || !value || a in flags) throw commandError('usage', `Usage: ${MAKE}`);
			flags[a] = value;
		}
	}
	const prompt = words.join(' ').trim();
	if (!prompt) throw commandError('usage', `Usage: ${MAKE}`);
	if (prompt.length > LIMITS.prompt) throw commandError('usage', `A prompt has at most ${LIMITS.prompt} characters`);
	const shape = flags['--shape'];
	if (shape !== undefined && !(SHAPES as readonly string[]).includes(shape)) throw commandError('usage', `A shape is one of ${SHAPES.join(', ')}`);
	const from = [...new Set((flags['--from'] ?? '').split(',').filter(Boolean))];
	if (from.length > LIMITS.sources) throw commandError('usage', `At most ${LIMITS.sources} pictures to start from`);
	return {prompt, from, ...(flags['--with'] && {maker: flags['--with']}), ...(shape && {shape})};
}

/** The one named, else the user's choice, else the only one that can. With several and no choice nobody is put first. */
export async function pick(makers: readonly Maker[], named: string | undefined, chosen: string | undefined): Promise<Maker> {
	const id = named ?? chosen;
	if (id !== undefined) {
		const m = makers.find(x => x.id === id);
		if (!m) throw commandError('not-found', `Nobody draws under the name ${plain(id, 30)}. There are: ${makers.map(x => x.id).join(', ') || 'none'}`);
		const problem = await m.problem();
		if (problem !== undefined) throw failed(problem);
		return m;
	}
	const states = await Promise.all(makers.map(async m => ({m, problem: await m.problem()})));
	const ready = states.filter(s => s.problem === undefined).map(s => s.m);
	if (ready.length === 1) return ready[0]!;
	if (ready.length === 0) throw failed(`Nobody can draw now. ${states.map(s => s.problem).join('. ')}`);
	throw commandError('usage', `Several can draw: ${ready.map(m => m.id).join(', ')}. Name one with --with, or let the user choose one for good: picture use <maker>`);
}

export function createCommand({settings, place, log}: CommandDeps): Command {
	const make = async (args: string[], ctx: CommandContext): Promise<void> => {
		const o = parseMake(args);
		const at = place(ctx);
		const maker = await pick(allMakers(), o.maker, await settings.maker());
		const no = usageRefusal('work', maker.id);
		if (no !== undefined) throw failed(no);
		const from: Source[] = [];
		for (const id of o.from) {
			const {file, bytes} = await readShared(id, readPlain);
			const mediaType = imageTypeOf(bytes);
			if (!mediaType) throw failed(`${file.id} ${file.name} is no picture`);
			if (bytes.length > LIMITS.sourceBytes) throw failed(`${file.id} is larger than ${LIMITS.sourceBytes / 1024 / 1024} MB`);
			from.push({mediaType, data: bytes});
		}
		const started = Date.now();
		let made;
		try {
			made = await maker.make({prompt: o.prompt, from, ...(o.shape && {shape: o.shape}), ...(ctx.signal && {signal: ctx.signal})});
		} catch (err) {
			if (err instanceof PictureError) throw failed(plain(err.message, 600));
			throw err;
		}
		const type = imageTypeOf(made.data);
		noteUsage({calls: 1, input: made.tokens?.input ?? 0, output: made.tokens?.output ?? 0, cacheRead: 0, cacheWrite: 0, model: made.model, provider: maker.id, purpose: 'picture', ...(!made.tokens && {about: true as const}), ...(at.session !== undefined && {session: at.session})});
		if (!type) throw failed(`${maker.label} gave something that is no picture`);
		const f = await sharedFiles().put(made.data, `picture.${type.slice('image/'.length).replace('jpeg', 'jpg')}`, maker.label);
		log.info('picture made', {maker: maker.id, ms: Date.now() - started, bytes: f.size});
		let shown = false;
		if (at.self === undefined) {
			try {
				await at.show({name: f.name, path: f.path});
				shown = true;
			} catch (err) {
				log.warn('picture not shown', {error: String(err)});
			}
		}
		ctx.print(`${f.id}  ${f.name}  drawn by ${maker.label}${shown ? '; the user sees it in the chat' : at.self === undefined ? '; it could not be shown in the chat' : '; name its id in your report'}  ${f.path}`);
	};

	return {
		name: 'picture',
		description: 'Draws and changes pictures for a chat of any model',
		usage: 'picture <subcommand>',
		args: [{name: 'subcommand', description: 'What to do'}],
		service: true,
		agent: 'safe',
		subcommands: [
			{name: 'make', usage: MAKE, description: 'Draws a picture and shows it in the chat', agent: 'confirm', args: [{name: 'prompt', description: 'What to draw', repeatable: true}], options: [{name: '--from', value: '<files>', description: 'Ids of up to three pictures to change or start from: f1,f2'}, {name: '--with', value: '<maker>', description: 'Who draws (picture makers)'}, {name: '--shape', value: '<shape>', description: `Width to height: ${SHAPES.join(', ')}`}], notes: ['The prompt and the pictures go to the service that draws; it may cost money']},
			{name: 'makers', usage: 'picture makers', description: 'Who can draw, and what the others miss', agent: 'safe'},
			{name: 'use', usage: 'picture use <maker>', description: 'Who draws when nobody is named', agent: 'confirm', args: [{name: 'maker', description: 'Its name; none: ask each time'}]},
		],
		run: async ([sub = 'makers', ...args], ctx) => {
			switch (sub) {
				case 'make':
					return make(args, ctx);
				case 'makers': {
					const chosen = await settings.maker();
					for (const m of allMakers()) ctx.print(`${m.id}${m.id === chosen ? ' (chosen)' : ''}  ${plain((await m.problem()) ?? 'ready', 400)}`);
					return;
				}
				case 'use': {
					if (args.length !== 1) throw commandError('usage', 'Usage: picture use <maker>');
					const id = args[0]!;
					if (id !== 'none' && !allMakers().some(m => m.id === id)) throw commandError('not-found', `Nobody draws under the name ${plain(id, 30)} (picture makers)`);
					await settings.setMaker(id === 'none' ? undefined : id);
					return ctx.print(id === 'none' ? 'Nobody is chosen; name one with --with.' : `${id} draws from now on.`);
				}
				default:
					throw commandError('usage', `Unknown subcommand "${plain(sub, 40)}". See "help picture"`);
			}
		},
	};
}
