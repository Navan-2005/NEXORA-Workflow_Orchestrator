import { Link } from 'react-router-dom';
import { Trash2, Workflow } from 'lucide-react';
import Button from './ui/Button.jsx';

export default function WorkflowCard({ workflow, onDelete }) {
	return (
		<li className="card workflow-card">
			<Link to={`/workflows/${workflow.id}`} className="workflow-card-main">
				<span className="icon-tile" style={{ '--c': 'var(--primary)' }}>
					<Workflow size={16} aria-hidden="true" />
				</span>
				<strong>{workflow.name}</strong>
			</Link>
			<div className="workflow-card-foot">
				<span>Updated {new Date(workflow.updated_at).toLocaleString()}</span>
				<Button
					variant="ghost"
					size="sm"
					className="danger-text"
					icon={Trash2}
					aria-label={`Delete workflow ${workflow.name}`}
					onClick={() => onDelete(workflow)}
				/>
			</div>
		</li>
	);
}
