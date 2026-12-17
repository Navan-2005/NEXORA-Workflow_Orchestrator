// Credential types. The form on the client is built from `fields`. `secret` fields are never sent back to the browser.
const nodemailer = require('nodemailer');
const { resolvePublic } = require('./netGuard');

const fail = (message) => Object.assign(new Error(message), { status: 400 });

const HOST_PATTERN = /^[A-Za-z0-9.:\-\[\]]{1,255}$/;

const HEADER_NAME = /^[A-Za-z0-9!#$%&'*+.^_`|~-]{1,100}$/;
const HOST_RULE = /^(\*\.)?[A-Za-z0-9]([A-Za-z0-9.-]{0,251}[A-Za-z0-9])?$/;
const text = (value, max) => String(value ?? '').trim().slice(0, max);

// "Allowed hosts" limits where a token can go. An empty list allows any host. "*.example.com" matches sub-domains.
const hostsField = (defaultValue = '') => ({
	name: 'allowedHosts',
	label: 'Allowed hosts',
	type: 'text',
	default: defaultValue,
	placeholder: 'api.example.com, *.example.com',
	description: 'Comma separated. The token is sent only to these hosts. Empty: any host.',
});

function cleanHosts(value) {
	const hosts = String(value ?? '')
		.split(',')
		.map((host) => host.trim().toLowerCase())
		.filter(Boolean);
	if (hosts.length > 20 || hosts.some((host) => !HOST_RULE.test(host))) {
		throw fail('Allowed hosts: use host names separated by commas, for example api.example.com');
	}
	return hosts.join(', ');
}

const required = (data, name, label) => {
	const value = text(data[name], 4000);
	if (!value) throw fail(`${label} is required`);
	return value;
};

const basic = (user, password) => `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`;

// Each HTTP credential type builds the headers for a request with `headers(data)`.
const httpTypes = {
	bearer: {
		label: 'API token (Bearer)',
		fields: [
			{ name: 'token', label: 'Token', type: 'password', secret: true },
			{ name: 'headerName', label: 'Header name', type: 'text', default: 'Authorization' },
			{ name: 'prefix', label: 'Prefix', type: 'text', default: 'Bearer', description: 'Put before the token. Empty: the token alone.' },
			hostsField(),
		],
		validate: (data) => {
			const headerName = text(data.headerName, 100) || 'Authorization';
			if (!HEADER_NAME.test(headerName)) throw fail('Header name is not valid');
			return {
				token: required(data, 'token', 'Token'),
				headerName,
				prefix: text(data.prefix, 40),
				allowedHosts: cleanHosts(data.allowedHosts),
			};
		},
		headers: (data) => ({ [data.headerName]: data.prefix ? `${data.prefix} ${data.token}` : data.token }),
	},
	basic: {
		label: 'Basic auth',
		fields: [
			{ name: 'user', label: 'User', type: 'text' },
			{ name: 'password', label: 'Password', type: 'password', secret: true },
			hostsField(),
		],
		validate: (data) => ({
			user: text(data.user, 255),
			password: String(data.password ?? '').slice(0, 1000),
			allowedHosts: cleanHosts(data.allowedHosts),
		}),
		headers: (data) => ({ Authorization: basic(data.user, data.password) }),
	},
	header: {
		label: 'Custom header',
		fields: [
			{ name: 'headerName', label: 'Header name', type: 'text', placeholder: 'X-API-Key' },
			{ name: 'value', label: 'Value', type: 'password', secret: true },
			hostsField(),
		],
		validate: (data) => {
			const headerName = text(data.headerName, 100);
			if (!HEADER_NAME.test(headerName)) throw fail('Header name is not valid');
			return { headerName, value: required(data, 'value', 'Value'), allowedHosts: cleanHosts(data.allowedHosts) };
		},
		headers: (data) => ({ [data.headerName]: data.value }),
	},
	github: {
		label: 'GitHub token',
		fields: [
			{ name: 'token', label: 'Personal access token', type: 'password', secret: true },
			hostsField('api.github.com'),
		],
		validate: (data) => ({ token: required(data, 'token', 'Token'), allowedHosts: cleanHosts(data.allowedHosts) }),
		headers: (data) => ({ Authorization: `Bearer ${data.token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'nexora' }),
	},
	azuredevops: {
		label: 'Azure DevOps PAT',
		fields: [
			{ name: 'organization', label: 'Organization', type: 'text', placeholder: 'my-organization' },
			{ name: 'pat', label: 'Personal access token', type: 'password', secret: true },
			hostsField('dev.azure.com'),
		],
		validate: (data) => {
			const organization = text(data.organization, 100);
			if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(organization)) throw fail('Organization is required');
			return { organization, pat: required(data, 'pat', 'Token'), allowedHosts: cleanHosts(data.allowedHosts) };
		},
		headers: (data) => ({ Authorization: basic('', data.pat) }),
	},
};

const types = {
	...httpTypes,
	smtp: {
		label: 'SMTP',
		fields: [
			{ name: 'user', label: 'User', type: 'text' },
			{ name: 'password', label: 'Password', type: 'password', secret: true },
			{ name: 'host', label: 'Host', type: 'text', placeholder: 'smtp.example.com' },
			{ name: 'port', label: 'Port', type: 'number', default: 465 },
			{ name: 'secure', label: 'SSL/TLS', type: 'boolean', default: true },
			{
				name: 'disableStartTls',
				label: 'Disable STARTTLS',
				type: 'boolean',
				default: false,
				showWhen: { secure: false },
			},
			{ name: 'hostName', label: 'Client Host Name', type: 'text' },
		],
		validate(data) {
			const host = String(data.host ?? '').trim();
			if (!HOST_PATTERN.test(host)) throw fail('Host is required');
			const port = Number(data.port);
			if (!Number.isInteger(port) || port < 1 || port > 65535) throw fail('Port must be from 1 to 65535');
			return {
				host,
				port,
				secure: data.secure === true || data.secure === 'true',
				disableStartTls: data.disableStartTls === true || data.disableStartTls === 'true',
				user: String(data.user ?? '').slice(0, 255),
				password: String(data.password ?? '').slice(0, 1000),
				hostName: String(data.hostName ?? '').slice(0, 255),
			};
		},
	},
};

// The connection uses the checked address, so a later DNS change cannot move it to a private address.
async function createSmtpTransport(data) {
	const [address] = process.env.ALLOW_PRIVATE_SMTP === 'true' ? [data.host] : await resolvePublic(data.host);
	return nodemailer.createTransport({
		host: address,
		port: data.port,
		secure: data.secure,
		ignoreTLS: !data.secure && data.disableStartTls,
		name: data.hostName || undefined,
		auth: data.user ? { user: data.user, pass: data.password } : undefined,
		tls: { servername: data.host },
		connectionTimeout: 10000,
		greetingTimeout: 10000,
		socketTimeout: 15000,
	});
}

async function testSmtp(data) {
	const transport = await createSmtpTransport(data);
	try {
		await transport.verify();
	} finally {
		transport.close();
	}
}

const hostMatches = (rule, host) => (rule.startsWith('*.') ? host.endsWith(rule.slice(1)) : host === rule);

// The auth headers of an HTTP credential for one URL. A host outside "Allowed hosts" is refused.
function authHeadersFor(type, data, url) {
	const def = httpTypes[type];
	if (!def) throw new Error('This credential type cannot be used for HTTP requests');
	const rules = String(data.allowedHosts || '').split(',').map((host) => host.trim()).filter(Boolean);
	const host = new URL(url).hostname.toLowerCase();
	if (rules.length > 0 && !rules.some((rule) => hostMatches(rule, host))) {
		throw new Error(`The credential is not allowed for the host "${host}". Change "Allowed hosts" in the credential.`);
	}
	return def.headers(data);
}

async function checkStatus(url, headers) {
	const response = await fetch(url, { headers, redirect: 'manual', signal: AbortSignal.timeout(10000) });
	if (!response.ok) throw new Error(`The server answered with status ${response.status}`);
}

const testGithub = (data) => checkStatus('https://api.github.com/user', httpTypes.github.headers(data));
const testAzure = (data) =>
	checkStatus(`https://dev.azure.com/${encodeURIComponent(data.organization)}/_apis/projects?$top=1`, httpTypes.azuredevops.headers(data));

const tests = { smtp: testSmtp, github: testGithub, azuredevops: testAzure };

module.exports = { types, tests, createSmtpTransport, authHeadersFor, httpCredentialTypes: Object.keys(httpTypes) };
