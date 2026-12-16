const path = require('node:path');
const { Worker } = require('node:worker_threads');

const TOTAL_TIMEOUT_MS = 15000;

// Calls the function `fnName` from `code` once for each list in `calls`. Returns the list of results.
function runInSandbox({ code, fnName, calls }) {
	return new Promise((resolve, reject) => {
		const worker = new Worker(path.join(__dirname, 'sandboxWorker.js'), {
			workerData: { code, fnName, calls },
			env: {},
			resourceLimits: { maxOldGenerationSizeMb: 64, maxYoungGenerationSizeMb: 16, stackSizeMb: 4 },
		});
		let settled = false;
		const finish = (fn, value) => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			worker.terminate();
			fn(value);
		};
		const timer = setTimeout(
			() => finish(reject, new Error(`The code ran longer than ${TOTAL_TIMEOUT_MS / 1000} seconds`)),
			TOTAL_TIMEOUT_MS,
		);
		worker.on('message', (message) =>
			message.error ? finish(reject, new Error(message.error)) : finish(resolve, message.results),
		);
		worker.on('error', (error) =>
			finish(reject, new Error(error.code === 'ERR_WORKER_OUT_OF_MEMORY' ? 'The code used too much memory' : error.message)),
		);
		worker.on('exit', () => finish(reject, new Error('The code stopped before it returned')));
	});
}

module.exports = { runInSandbox };
