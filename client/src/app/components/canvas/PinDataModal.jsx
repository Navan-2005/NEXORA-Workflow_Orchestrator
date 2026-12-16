import { useState } from 'react';
import Button from '../ui/Button.jsx';
import Modal from '../ui/Modal.jsx';

const isPlain = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

// Edit the pinned output of one block as a list of JSON objects.
export default function PinDataModal({ ports, pin, onSave, onClose }) {
	const [port, setPort] = useState(ports[0]);
	const [texts, setTexts] = useState(() =>
		Object.fromEntries(
			ports.map((name) => [name, JSON.stringify((pin?.outputs?.[name] || []).map((item) => item.json), null, 2) || '[]']),
		),
	);
	const [error, setError] = useState('');

	const submit = (event) => {
		event.preventDefault();
		let parsed;
		try {
			parsed = JSON.parse(texts[port]);
		} catch {
			setError('This is not valid JSON.');
			return;
		}
		const list = Array.isArray(parsed) ? parsed : [parsed];
		if (list.length === 0 || !list.every(isPlain)) {
			setError('Enter an object, or a list of objects, for example { "email": "a@b.com" }.');
			return;
		}
		onSave({ ...(pin?.outputs || {}), [port]: list.map((json) => ({ json })) });
	};

	return (
		<Modal
			title="Pin data"
			onClose={onClose}
			onSubmit={submit}
			width={560}
			footer={
				<>
					<Button onClick={onClose}>Cancel</Button>
					<Button variant="primary" type="submit">
						Pin data
					</Button>
				</>
			}
		>
			<p className="hint">The block will return this data and will not run. Each object is one item.</p>
			{ports.length > 1 && (
				<label className="field">
					<span className="field-label">Output</span>
					<select value={port} onChange={(e) => setPort(e.target.value)}>
						{ports.map((name) => (
							<option key={name} value={name}>
								{name}
							</option>
						))}
					</select>
				</label>
			)}
			<textarea
				className="code-input"
				rows={12}
				spellCheck={false}
				aria-label="Pinned data"
				value={texts[port]}
				onChange={(e) => {
					setTexts({ ...texts, [port]: e.target.value });
					setError('');
				}}
			/>
			{error && (
				<p className="error" role="alert">
					{error}
				</p>
			)}
		</Modal>
	);
}
