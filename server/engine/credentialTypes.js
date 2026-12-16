// Credential types. The form on the client is built from `fields`. `secret` fields are never sent back to the browser.
const nodemailer = require('nodemailer');
const { resolvePublic } = require('./netGuard');

const fail = (message) => Object.assign(new Error(message), { status: 400 });

const HOST_PATTERN = /^[A-Za-z0-9.:\-\[\]]{1,255}$/;

const types = {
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

const tests = { smtp: testSmtp };

module.exports = { types, tests, createSmtpTransport };
