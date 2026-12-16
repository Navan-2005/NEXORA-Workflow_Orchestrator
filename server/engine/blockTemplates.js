// Function-block versions of some built-in blocks. The built-in blocks keep their own handlers.
// These templates are only used as a starting point when a user copies a built-in block.
const templates = {
	http: {
		returns: 'data',
		outputs: ['main'],
		params: { method: 'GET', url: '', headers: '{}', body: '' },
		code: `async function request(method, url, headers, body) {
  const verb = (method || 'GET').toUpperCase();
  const hasBody = verb !== 'GET' && body !== undefined && body !== '';
  const res = await fetch(url, {
    method: verb,
    headers: { ...(hasBody ? { 'Content-Type': 'application/json' } : {}), ...(headers || {}) },
    body: hasBody ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
  });
  const text = await res.text();
  let data = text;
  try { data = JSON.parse(text); } catch (e) {}
  return { status: res.status, ok: res.ok, data };
}`,
	},

	if: {
		returns: 'route',
		outputs: ['true', 'false'],
		params: { value1: '{{ $json.value }}', operator: 'equals', value2: '' },
		code: `function check(value1, operator, value2) {
  switch (operator) {
    case 'equals': return String(value1) === String(value2);
    case 'notEquals': return String(value1) !== String(value2);
    case 'contains': return String(value1 ?? '').includes(String(value2 ?? ''));
    case 'greaterThan': return value1 != null && Number(value1) > Number(value2);
    case 'lessThan': return value1 != null && Number(value1) < Number(value2);
    case 'isEmpty': return value1 === undefined || value1 === null || value1 === '';
    case 'exists': return value1 !== undefined && value1 !== null;
    default: throw new Error('Unknown operator ' + operator);
  }
}`,
	},

	code: {
		returns: 'data',
		outputs: ['main'],
		params: { item: '{{ $json }}' },
		code: `function run(item) {
  // item is the data of the current item. Return the new data for it.
  return item;
}`,
	},
};

module.exports = { templates };
