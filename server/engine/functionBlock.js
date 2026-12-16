// Function blocks: the user writes one plain function. The server reads its parameters,
// fills them from the block settings for each item, and wraps the result in the fixed item format.
const { resolve } = require('./expressions');
const { isObject } = require('./items');
const { runInSandbox } = require('./sandbox');

const MAX_ARGS = 20;
const NAME = /^[A-Za-z_$][\w$]*$/;
const SIGNATURE = /(?:^|[\s;{}])(async\s+)?function\s*(\*?)\s*([A-Za-z_$][\w$]*)\s*\(([^)]*)\)/;

// Finds the first function in the code. Returns its name and the names of its parameters.
function parseSignature(code) {
	const text = String(code ?? '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
	const match = text.match(SIGNATURE);
	if (!match) throw new Error('Write a function, for example: function add(a, b) { return a + b; }');
	if (match[2]) throw new Error('Generator functions are not supported');
	const args = match[4].split(',').map((part) => part.trim()).filter(Boolean);
	if (args.length > MAX_ARGS) throw new Error(`A function can have at most ${MAX_ARGS} parameters`);
	for (const arg of args) {
		if (!NAME.test(arg)) throw new Error(`Parameter "${arg}" must be a plain name (no defaults, no destructuring)`);
	}
	if (new Set(args).size !== args.length) throw new Error('Parameter names must be different');
	return { name: match[3], args };
}

// A setting is a JSON value (5, "text", true, {"a":1}) or plain text. {{ $json.x }} is replaced for each item.
function evalArg(raw, json) {
	if (typeof raw !== 'string') return resolve(raw, json);
	if (raw.trim() === '') return undefined;
	try {
		return resolve(JSON.parse(raw), json);
	} catch {
		return resolve(raw, json);
	}
}

const wrap = (value) => ({ json: isObject(value) ? value : { result: value } });

async function runFunctionBlock(definition, params, items) {
	const { name, args } = parseSignature(definition.code);
	const calls = items.map((item) => args.map((arg) => evalArg(params[arg], item.json)));
	const results = calls.length ? await runInSandbox({ code: definition.code, fnName: name, calls }) : [];

	if (definition.returns === 'route') {
		const outputs = Object.fromEntries(definition.outputs.map((port) => [port, []]));
		results.forEach((result, index) => {
			if (result === null || result === undefined) return;
			const port = result === true ? 'true' : result === false ? 'false' : String(result);
			if (!Object.hasOwn(outputs, port)) {
				throw new Error(`The function returned "${port}", which is not an output of this block`);
			}
			outputs[port].push(items[index]);
		});
		return outputs;
	}
	const main = results.flatMap((result) =>
		result === null || result === undefined ? [] : (Array.isArray(result) ? result : [result]).filter((v) => v !== null).map(wrap),
	);
	return { [definition.outputs[0]]: main };
}

module.exports = { parseSignature, evalArg, runFunctionBlock };
