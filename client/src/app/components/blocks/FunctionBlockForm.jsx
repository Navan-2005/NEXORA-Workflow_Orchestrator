import { useMemo, useState } from 'react';
import { Play } from 'lucide-react';
import { testBlock } from '../../api/blocks.js';
import Button from '../ui/Button.jsx';
import Field from '../ui/Field.jsx';
import CodeEditor from './CodeEditor.jsx';

export const FUNCTION_TEMPLATE = 'function add(a, b) {\n  const sum = a + b;\n  return sum;\n}';

const SIGNATURE = /(?:^|[\s;{}])(?:async\s+)?function\s*\*?\s*[A-Za-z_$][\w$]*\s*\(([^)]*)\)/;

// Mirrors the server: the settings of the block are the parameters of the first function.
function readArgs(code) {
	const text = code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
	const match = text.match(SIGNATURE);
	if (!match) return null;
	return match[1].split(',').map((part) => part.trim()).filter(Boolean);
}

function TestPanel({ form, args }) {
	const [sample, setSample] = useState('[{ "x": 2 }, { "x": 7 }]');
	const [result, setResult] = useState(null);
	const [testing, setTesting] = useState(false);

	const runTest = async () => {
		setResult(null);
		let items;
		try {
			items = JSON.parse(sample);
		} catch {
			setResult({ error: 'Sample input must be valid JSON, for example [{ "x": 1 }]' });
			return;
		}
		setTesting(true);
		try {
			const { outputs } = await testBlock({
				kind: 'function',
				code: form.code,
				returns: form.returns,
				outputs: form.outputs,
				params: Object.fromEntries((args || []).map((name) => [name, form.params[name] ?? ''])),
				items: Array.isArray(items) ? items : [items],
			});
			setResult({ outputs });
		} catch (err) {
			setResult({ error: err.message });
		} finally {
			setTesting(false);
		}
	};

	return (
		<section className="card be-panel" aria-label="Test">
			<div className="row">
				<h3>Test</h3>
				<span className="muted">Run the function with sample items.</span>
			</div>
			<div className="test-panel">
				<div className="test-col">
					<Field label="Sample input items (JSON list)">
						<textarea className="mono-input" rows={4} spellCheck={false} value={sample} onChange={(e) => setSample(e.target.value)} />
					</Field>
					<Button icon={Play} onClick={runTest} loading={testing} className="test-run">
						{testing ? 'Running...' : 'Test block'}
					</Button>
				</div>
				<div className="test-col">
					<span className="field-label">Result</span>
					{!result && <p className="hint">The result shows here.</p>}
					{result?.error && (
						<p className="banner banner-error" role="alert">
							{result.error}
						</p>
					)}
					{result?.outputs && <pre>{JSON.stringify(result.outputs, null, 2)}</pre>}
				</div>
			</div>
		</section>
	);
}

// part: "test" (top panel), "settings" (left column) or "code" (right column).
export default function FunctionBlockForm({ form, set, part }) {
	const args = useMemo(() => readArgs(form.code), [form.code]);
	const route = form.returns === 'route';
	const setArg = (name, value) => set({ params: { ...form.params, [name]: value } });

	if (part === 'test') return <TestPanel form={form} args={args} />;

	if (part === 'code') {
		return (
			<>
				<Field
					label="Function (JavaScript)"
					help="Write one function. Its parameters become the settings of the block. You can use async/await and fetch (public addresses only). Time limit: 15 seconds."
				>
					<CodeEditor label="Function (JavaScript)" value={form.code} onChange={(code) => set({ code })} />
				</Field>
				<div className="contract">
					<strong>Fixed by the platform (read only)</strong>
					<div className="contract-row">
						<span className="muted">Input</span>
						<code>{'{ "items": [ { "json": { ... } } ] }'}</code>
					</div>
					<div className="contract-row">
						<span className="muted">Output</span>
						<code>{'{ "outputs": { "' + (route ? form.outputs[0] || 'port' : 'main') + '": [ { "json": { ... } } ] } }'}</code>
					</div>
					<small className="muted">
						The function runs once for each input item. Return an object, a value or a list. The server wraps the
						result. A plain value becomes {'{ "result": value }'}. Return nothing to emit no item.
					</small>
				</div>
			</>
		);
	}

	return (
		<>
			<Field label="What the function returns">
				<select
					value={form.returns}
					onChange={(e) =>
						set({
							returns: e.target.value,
							outputs: e.target.value === 'route' ? ['true', 'false'] : ['main'],
						})
					}
				>
					<option value="data">New data (sent to main)</option>
					<option value="route">An output name or true/false (the item is passed on unchanged)</option>
				</select>
			</Field>
			{route && (
				<Field
					label="Outputs (comma separated)"
					help='Return true or false for the outputs "true" and "false", or return an output name.'
				>
					<input
						value={form.outputs.join(', ')}
						onChange={(e) => set({ outputs: e.target.value.split(',').map((name) => name.trim()).filter(Boolean) })}
					/>
				</Field>
			)}

			<h3>Settings (from the function parameters)</h3>
			{args === null && (
				<p className="banner banner-error">
					No function found. Example: function add(a, b) {'{ return a + b; }'}
				</p>
			)}
			{args?.length === 0 && <p className="muted">The function has no parameters.</p>}
			{args?.map((name) => (
				<Field key={name} label={name}>
					<input
						placeholder={'Default value: 5, "text", true, {"a":1} or {{ $json.field }}'}
						value={form.params[name] ?? ''}
						onChange={(e) => setArg(name, e.target.value)}
					/>
				</Field>
			))}
			<p className="field-help">
				A setting is a JSON value or plain text. Use <code>{'{{ $json.field }}'}</code> to read a field of the current item.
			</p>
		</>
	);
}
