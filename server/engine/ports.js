// The output ports of a block. Most blocks have fixed ports. A Switch block has one port for each rule and a fallback.
const MAX_SWITCH_RULES = 10;
const FALLBACK = 'fallback';
const RULE_ID = /^[A-Za-z0-9_-]{1,20}$/;

function switchRules(params) {
	const rules = Array.isArray(params?.rules) ? params.rules : [];
	if (rules.length === 0) throw new Error('Switch: add at least one rule');
	if (rules.length > MAX_SWITCH_RULES) throw new Error(`Switch: use at most ${MAX_SWITCH_RULES} rules`);
	const seen = new Set();
	for (const rule of rules) {
		if (!rule || !RULE_ID.test(String(rule.id)) || rule.id === FALLBACK || seen.has(rule.id)) {
			throw new Error('Switch: a rule has a wrong or repeated id. Remove the rule and add it again');
		}
		seen.add(rule.id);
	}
	return rules;
}

function portsOf(definition, params) {
	if (definition?.builtin && definition.type === 'switch') {
		return [...switchRules(params).map((rule) => rule.id), FALLBACK];
	}
	return definition.outputs;
}

// Names to show for dynamic ports. Other blocks use the port name.
function portLabels(definition, params) {
	if (!(definition?.builtin && definition.type === 'switch')) return undefined;
	return {
		...Object.fromEntries(
			switchRules(params).map((rule, index) => [rule.id, String(rule.name || '').trim() || `Rule ${index + 1}`]),
		),
		[FALLBACK]: 'Fallback',
	};
}

module.exports = { portsOf, portLabels, switchRules, FALLBACK, MAX_SWITCH_RULES };
