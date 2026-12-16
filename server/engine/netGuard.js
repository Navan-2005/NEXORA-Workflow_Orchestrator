// Checks for addresses that a user-supplied host must not reach (private, loopback, link-local).
const dns = require('node:dns').promises;
const net = require('node:net');

function isPrivateV4(ip) {
	const [a, b] = ip.split('.').map(Number);
	return (
		a === 0 || a === 10 || a === 127 || a >= 224 ||
		(a === 100 && b >= 64 && b <= 127) ||
		(a === 169 && b === 254) ||
		(a === 172 && b >= 16 && b <= 31) ||
		(a === 192 && b === 168)
	);
}

function isPrivate(ip) {
	if (net.isIPv4(ip)) return isPrivateV4(ip);
	const text = ip.toLowerCase();
	if (text === '::' || text === '::1') return true;
	if (text.startsWith('::ffff:')) {
		const mapped = text.slice(7);
		return net.isIPv4(mapped) ? isPrivateV4(mapped) : true;
	}
	return /^f[cd]/.test(text) || /^fe[89ab]/.test(text);
}

// Returns the addresses of a host. Throws when one of them is private.
async function resolvePublic(hostname) {
	const host = hostname.replace(/^\[|\]$/g, '');
	const addresses = net.isIP(host) ? [host] : (await dns.lookup(host, { all: true })).map((entry) => entry.address);
	if (addresses.length === 0 || addresses.some(isPrivate)) throw new Error('Private addresses are not allowed');
	return addresses;
}

module.exports = { isPrivate, resolvePublic };
