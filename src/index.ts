import type {ModulePlugin} from '../../../src/api.js';
import {createCommand} from './commands.js';
import {keyOf} from './credentials.js';
import {bindToChat, workFrom} from './deps/chat.js';
import {noopLog} from './deps/host.js';
import {registerMaker} from './maker.js';
import {geminiMaker, grokMaker} from './makers.js';
import {createSettings} from './settings.js';

const plugin: ModulePlugin = host => {
	const log = host.log ?? noopLog;
	bindToChat('picture');
	const offs = [registerMaker(geminiMaker({key: () => keyOf('gemini-key', 'Gemini', host.credentials, log)})), registerMaker(grokMaker({key: () => keyOf('xai-key', 'Grok', host.credentials, log)}))];
	host.onDispose?.(() => offs.forEach(off => off()));
	return [createCommand({settings: createSettings(host.dataDir), place: ctx => workFrom(ctx), log})];
};

export default plugin;
