import { useEffect, useState } from 'react';
import { KeyRound, Pencil, Plus, Trash2 } from 'lucide-react';
import { deleteCredential, listCredentialTypes, listCredentials } from '../api/credentials.js';
import CredentialModal from '../components/credentials/CredentialModal.jsx';
import Button from '../components/ui/Button.jsx';
import Field from '../components/ui/Field.jsx';
import Modal from '../components/ui/Modal.jsx';
import { useFeedback } from '../components/ui/Feedback.jsx';

// The home page for credentials. A saved credential can be used by blocks in every workflow.
export default function CredentialsView() {
	const [credentials, setCredentials] = useState(null);
	const [types, setTypes] = useState([]);
	const [error, setError] = useState('');
	const [picking, setPicking] = useState(false);
	const [newType, setNewType] = useState('');
	const [dialog, setDialog] = useState(null);
	const feedback = useFeedback();

	const labelOf = (type) => types.find((item) => item.type === type)?.label || type;

	const load = () =>
		listCredentials()
			.then(setCredentials)
			.catch((err) => {
				setCredentials((current) => current || []);
				setError(err.message);
			});

	useEffect(() => {
		load();
		listCredentialTypes()
			.then((list) => {
				setTypes(list);
				setNewType(list[0]?.type || '');
			})
			.catch((err) => setError(err.message));
	}, []);

	const startNew = (event) => {
		event.preventDefault();
		setPicking(false);
		setDialog({ id: null, type: newType });
	};

	const handleDelete = async (credential) => {
		const used = credential.usedBy?.length
			? ` It is used in: ${credential.usedBy.join(', ')}. Those blocks will stop working.`
			: '';
		const ok = await feedback.confirm({
			title: 'Delete credential?',
			message: `"${credential.name}" will be deleted.${used}`,
			confirmLabel: 'Delete',
		});
		if (!ok) return;
		try {
			await deleteCredential(credential.id);
			feedback.success('Credential deleted.');
			load();
		} catch (err) {
			feedback.error(err.message);
		}
	};

	return (
		<section>
			<div className="page-head">
				<h1>Credentials</h1>
				<Button variant="primary" icon={Plus} onClick={() => setPicking(true)} disabled={types.length === 0}>
					Add credential
				</Button>
			</div>
			<p className="hint">Save a token or password once. Blocks in any workflow can use it. Secret values are never shown again.</p>
			{error && (
				<p className="banner banner-error" role="alert">
					{error}
				</p>
			)}
			{credentials === null && <p className="muted">Loading...</p>}
			{credentials?.length === 0 && (
				<div className="empty">
					<KeyRound size={32} aria-hidden="true" />
					<h3>No credentials yet</h3>
					<p>Add a GitHub token, an Azure DevOps PAT, an API token or an SMTP account.</p>
				</div>
			)}
			{credentials?.length > 0 && (
				<div className="history-table-wrap">
					<table className="history-table">
						<thead>
							<tr>
								<th scope="col">Name</th>
								<th scope="col">Type</th>
								<th scope="col">Used in</th>
								<th scope="col">Updated</th>
								<th scope="col">
									<span className="sr-only">Actions</span>
								</th>
							</tr>
						</thead>
						<tbody>
							{credentials.map((item) => (
								<tr key={item.id}>
									<td>{item.name}</td>
									<td>{labelOf(item.type)}</td>
									<td>{item.usedBy?.length ? item.usedBy.join(', ') : 'Not used'}</td>
									<td>{new Date(item.updated_at).toLocaleString()}</td>
									<td>
										<Button size="sm" variant="ghost" icon={Pencil} aria-label={`Edit ${item.name}`} onClick={() => setDialog({ id: item.id, type: item.type })} />
										<Button size="sm" variant="ghost" icon={Trash2} aria-label={`Delete ${item.name}`} onClick={() => handleDelete(item)} />
									</td>
								</tr>
							))}
						</tbody>
					</table>
				</div>
			)}
			{picking && (
				<Modal
					title="Add credential"
					onClose={() => setPicking(false)}
					onSubmit={startNew}
					footer={
						<>
							<Button onClick={() => setPicking(false)}>Cancel</Button>
							<Button type="submit" variant="primary">
								Continue
							</Button>
						</>
					}
				>
					<Field label="Type">
						<select value={newType} onChange={(e) => setNewType(e.target.value)}>
							{types.map((item) => (
								<option key={item.type} value={item.type}>
									{item.label}
								</option>
							))}
						</select>
					</Field>
				</Modal>
			)}
			{dialog && (
				<CredentialModal
					credentialType={dialog.type}
					credentialId={dialog.id}
					onClose={() => setDialog(null)}
					onSaved={() => {
						setDialog(null);
						load();
					}}
					onDeleted={() => {
						setDialog(null);
						load();
					}}
				/>
			)}
		</section>
	);
}
