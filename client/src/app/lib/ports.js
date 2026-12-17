// The output ports of a block. Keep this in line with server/engine/ports.js.
export const MAX_SWITCH_RULES = 10;
export const FALLBACK = 'fallback';

const isSwitch = (definition) => definition?.builtin && definition.type === 'switch';

export const rulesOf = (params) => (Array.isArray(params?.rules) ? params.rules : []);

export function portsOf(definition, params) {
	if (isSwitch(definition)) return [...rulesOf(params).map((rule) => rule.id), FALLBACK];
	return definition?.outputs?.length ? definition.outputs : ['main'];
}

export function portLabelsOf(definition, params) {
	if (!isSwitch(definition)) return {};
	return {
		...Object.fromEntries(rulesOf(params).map((rule, index) => [rule.id, String(rule.name || '').trim() || `Rule ${index + 1}`])),
		[FALLBACK]: 'Fallback',
	};
}
