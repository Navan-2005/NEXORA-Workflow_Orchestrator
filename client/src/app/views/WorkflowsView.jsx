import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Upload, Workflow } from 'lucide-react';
import { createWorkflow, deleteWorkflow, getWorkflows, importWorkflow } from '../api/workflows.js';
import WorkflowCard from '../components/WorkflowCard.jsx';
import Button from '../components/ui/Button.jsx';
import Field from '../components/ui/Field.jsx';
import Modal from '../components/ui/Modal.jsx';
import { useFeedback } from '../components/ui/Feedback.jsx';

export default function WorkflowsView() {
	const [workflows, setWorkflows] = useState(null);
	const [name, setName] = useState('');
	const [creating, setCreating] = useState(false);
	const [open, setOpen] = useState(false);
	const [error, setError] = useState('');
	const feedback = useFeedback();
	const navigate = useNavigate();

	const load = () =>
		getWorkflows()
			.then(setWorkflows)
			.catch((err) => {
				setWorkflows((current) => current || []);
				setError(err.message);
			});

	useEffect(() => {
		load();
	}, []);

	const handleCreate = async (event) => {
		event.preventDefault();
		setCreating(true);
		try {
			await createWorkflow({ name });
			setName('');
			setOpen(false);
			feedback.success('Workflow created.');
			load();
		} catch (err) {
			feedback.error(err.message);
		}
		setCreating(false);
	};

	const handleDelete = async (workflow) => {
		const ok = await feedback.confirm({
			title: 'Delete workflow?',
			message: `"${workflow.name}" will be deleted. You cannot undo this.`,
			confirmLabel: 'Delete',
		});
		if (!ok) return;
		try {
			await deleteWorkflow(workflow.id);
			feedback.success('Workflow deleted.');
			load();
		} catch (err) {
			feedback.error(err.message);
		}
	};

	const openDialog = () => setOpen(true);

	const fileInput = useRef(null);
	const handleImport = async (event) => {
		const file = event.target.files?.[0];
		event.target.value = '';
		if (!file) return;
		try {
			if (file.size > 4_000_000) throw new Error('The file is too large (4 MB at most).');
			let content;
			try {
				content = JSON.parse(await file.text());
			} catch {
				throw new Error('The file is not valid JSON.');
			}
			const created = await importWorkflow(content);
			feedback.success('Workflow imported. It is inactive. Check the credentials before you activate it.');
			navigate(`/workflows/${created.id}`);
		} catch (err) {
			feedback.error(err.message);
		}
	};

	return (
		<section>
			<div className="page-head">
				<h1>Workflows</h1>
				<input ref={fileInput} type="file" accept=".json,application/json" hidden onChange={handleImport} />
				<Button icon={Upload} onClick={() => fileInput.current?.click()}>
					Import
				</Button>
				<Button variant="primary" icon={Plus} onClick={openDialog}>
					Create workflow
				</Button>
			</div>
			{error && (
				<p className="banner banner-error" role="alert">
					{error}
				</p>
			)}
			{workflows === null && <p className="muted">Loading...</p>}
			{workflows?.length === 0 && (
				<div className="empty">
					<Workflow size={32} aria-hidden="true" />
					<h3>No workflows yet</h3>
					<p>Create a workflow to start.</p>
					<Button variant="primary" icon={Plus} onClick={openDialog}>
						Create workflow
					</Button>
				</div>
			)}
			{workflows?.length > 0 && (
				<ul className="wf-grid">
					{workflows.map((workflow) => (
						<WorkflowCard key={workflow.id} workflow={workflow} onDelete={handleDelete} />
					))}
				</ul>
			)}
			{open && (
				<Modal
					title="Create workflow"
					onClose={() => setOpen(false)}
					onSubmit={handleCreate}
					footer={
						<>
							<Button onClick={() => setOpen(false)}>Cancel</Button>
							<Button type="submit" variant="primary" loading={creating}>
								Create
							</Button>
						</>
					}
				>
					<Field label="Name">
						<input value={name} onChange={(e) => setName(e.target.value)} placeholder="My workflow" required maxLength={100} />
					</Field>
				</Modal>
			)}
		</section>
	);
}
