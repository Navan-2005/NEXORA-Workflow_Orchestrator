import { useEffect, useState } from 'react';
import { Plus, Workflow } from 'lucide-react';
import { createWorkflow, deleteWorkflow, getWorkflows } from '../api/workflows.js';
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

	return (
		<section>
			<div className="page-head">
				<h1>Workflows</h1>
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
