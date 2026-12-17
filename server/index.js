require('dotenv').config();
const express = require('express');
const cors = require('cors');
const routes = require('./routes');

const {init} = require('./db/init');

const app = express();
app.use(cors());

// Public webhook route. It has its own small body limit and needs no login.
const hookBody = [
	express.json({ limit: '1mb' }),
	express.urlencoded({ extended: false, limit: '1mb' }),
	express.text({ limit: '1mb' }),
];
app.all('/api/hook/:token', hookBody, require('./services/triggerService').handleWebhook);
app.all('/api/hook-test/:token', hookBody, require('./services/triggerService').handleTest);

app.use(express.json({ limit: '5mb' }));

app.get('/healthz', (req, res) => res.json({ status: 'ok' }));
app.use('/api', routes);

app.use((req, res) => res.status(404).json({ error: 'Not found' }));
app.use((err, req, res, next) => {
	if (err.status) return res.status(err.status).json({ error: err.message });
	console.error(err);
	res.status(500).json({ error: 'Internal server error' });
});

const port = process.env.PORT || 3000;
init()
	.then(() => require('./services/triggerService').start())
	.then(() => app.listen(port, () => console.log(`Server listening on port ${port}`)))
	.catch((error) => {
		console.error('Failed to initialise database', error);
		process.exit(1);
	});
