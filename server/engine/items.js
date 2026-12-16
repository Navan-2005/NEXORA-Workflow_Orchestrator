// Every block receives and returns items in one fixed format: { json: { ... } }.

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

const isItem = (value) =>
	isObject(value) && isObject(value.json) && Object.keys(value).every((key) => key === 'json');

// Wraps any value as an item. A plain object becomes the json of the item. Other values go under "value".
function toItem(value) {
	if (isItem(value)) return value;
	return { json: isObject(value) ? value : { value } };
}

const toItems = (value) => (Array.isArray(value) ? value : [value]).map(toItem);

const unwrap = (items) => items.map((item) => item.json);

// Checks the result of a block. Throws a clear error when the block breaks the output format.
function validateOutputs(outputs, declared, blockName) {
	if (!isObject(outputs)) throw new Error(`${blockName}: the block must return an object of outputs`);
	const clean = {};
	for (const [name, items] of Object.entries(outputs)) {
		if (!declared.includes(name)) throw new Error(`${blockName}: output "${name}" is not declared`);
		if (!Array.isArray(items)) throw new Error(`${blockName}: output "${name}" must be a list of items`);
		clean[name] = items.map((item, index) => {
			if (!isItem(item)) throw new Error(`${blockName}: item ${index + 1} of "${name}" must look like { json: {...} }`);
			return item;
		});
	}
	return clean;
}

module.exports = { isObject, isItem, toItem, toItems, unwrap, validateOutputs };
