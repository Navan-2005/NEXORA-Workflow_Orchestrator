const jwt = require('jsonwebtoken');

const secret = () => process.env.JWT_SECRET || 'dev-secret';

exports.signToken = (user) =>
	jwt.sign({ sub: user.id, email: user.email }, secret(), { expiresIn: '7d' });

exports.verifyToken = (token) => jwt.verify(token, secret());
