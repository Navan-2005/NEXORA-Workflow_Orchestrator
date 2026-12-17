import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2 } from 'lucide-react';
import {
	createCredential,
	deleteCredential,
	getCredential,
	listCredentialTypes,
	testCredential,
	updateCredential,
} from '../../api/credentials.js';
import Button from '../ui/Button.jsx';
import Field from '../ui/Field.jsx';
import Modal from '../ui/Modal.jsx';
import Toggle from '../ui/Toggle.jsx';
import { useFeedback } from '../ui/Feedback.jsx';

const defaultsFor = (type) => Object.fromEntries(type.fields.filter((f) => f.default !== undefined).map((f) => [f.name, f.default]));

// A dialog to create, edit or delete one credential. It opens from the settings of a block.
export default function CredentialModal({ credentialType, credentialId, onSaved, onDeleted, onClose }) {
	const [type, setType] = useState(null);
	const [name, setName] = useState('');
	const [data, setData] = useState({});
	const [secretsSet, setSecretsSet] = useState({});
	const [error, setError] = useState('');
	const [testResult, setTestResult] = useState(null);
	const [busy, setBusy] = useState(null);
	const feedback = useFeedback();
	const isNew = !credentialId;

	useEffect(() => {
		let active = true;
		(async () => {
			try {
				const types = await listCredentialTypes();
				const found = types.find((item) => item.type === credentialType);
				if (!found) throw new Error(`Unknown credential type "${credentialType}"`);
				const existing = credentialId ? await getCredential(credentialId) : null;
				if (!active) return;
				setType(found);
				setName(existing?.name || '');
				setData(existing?.data || defaultsFor(found));
				setSecretsSet(existing?.secrets || {});
			} catch (err) {
				if (active) setError(err.message);
			}
		})();
		return () => {
			active = false;
		};
	}, [credentialType, credentialId]);

	const setValue = (field, value) => setData((current) => ({ ...current, [field]: value }));
	const visible = (field) => !field.showWhen || Object.entries(field.showWhen).every(([key, expected]) => data[key] === expected);

	const run = async (action, label) => {
		setError('');
		setBusy(label);
		try {
			await action();
		} catch (err) {
			setError(err.message);
		}
		setBusy(null);
	};

	const save = (event) => {
		event.preventDefault();
		return run(async () => {
			const body = { name, type: credentialType, data };
			if (isNew) onSaved((await createCredential(body)).id);
			else {
				await updateCredential(credentialId, body);
				onSaved(credentialId);
			}
			feedback.success('Credential saved.');
		}, 'save');
	};

	const test = () =>
		run(async () => {
			setTestResult(null);
			setTestResult(await testCredential({ name, type: credentialType, data, id: credentialId }));
		}, 'test');

	const remove = async () => {
		const ok = await feedback.confirm({
			title: 'Delete credential?',
			message: `Delete "${name}"? Blocks that use it will stop working.`,
			confirmLabel: 'Delete',
		});
		if (!ok) return;
		return run(async () => {
			await deleteCredential(credentialId);
			onDeleted(credentialId);
			feedback.success('Credential deleted.');
		}, 'delete');
	};

	const disabled = !!busy || !type;

	return (
		<Modal
			title={isNew ? `New ${type?.label ?? ''} credential` : `Edit credential: ${name}`}
			onClose={onClose}
			onSubmit={save}
			footer={
				<>
					{!isNew && (
						<Button variant="danger" loading={busy === 'delete'} disabled={!!busy} onClick={remove}>
							Delete
						</Button>
					)}
					<span className="spacer" />
					{type?.testable && (
						<Button loading={busy === 'test'} disabled={disabled} onClick={test}>
							Test
						</Button>
					)}
					<Button onClick={onClose}>Cancel</Button>
					<Button type="submit" variant="primary" loading={busy === 'save'} disabled={disabled}>
						Save
					</Button>
				</>
			}
		>
			{!type && !error && <p className="muted">Loading...</p>}
			{type && (
				<>
					<Field label="Name">
						<input value={name} onChange={(e) => setName(e.target.value)} required maxLength={60} placeholder="My mail server" />
					</Field>
					{type.fields.filter(visible).map((field) =>
						field.type === 'boolean' ? (
							<Field key={field.name} help={field.description}>
								<Toggle checked={!!data[field.name]} onChange={(value) => setValue(field.name, value)} label={field.label} />
							</Field>
						) : (
							<Field key={field.name} label={field.label} help={field.description}>
								<input
									type={field.type === 'password' ? 'password' : field.type === 'number' ? 'number' : 'text'}
									autoComplete={field.type === 'password' ? 'new-password' : 'off'}
									value={data[field.name] ?? ''}
									placeholder={field.secret && secretsSet[field.name] ? 'Saved. Leave empty to keep it.' : field.placeholder}
									onChange={(e) => setValue(field.name, e.target.value)}
								/>
							</Field>
						),
					)}
				</>
			)}
			{error && (
				<p className="banner banner-error" role="alert">
					<AlertCircle size={16} aria-hidden="true" />
					{error}
				</p>
			)}
			{testResult && (
				<p className={`banner ${testResult.ok ? 'banner-success' : 'banner-error'}`} role="status">
					{testResult.ok ? <CheckCircle2 size={16} aria-hidden="true" /> : <AlertCircle size={16} aria-hidden="true" />}
					{testResult.ok ? 'Connection works.' : `Connection failed: ${testResult.error}`}
				</p>
			)}
		</Modal>
	);
}
