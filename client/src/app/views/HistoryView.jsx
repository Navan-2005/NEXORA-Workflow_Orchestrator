import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Background, Controls, ReactFlow } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { ArrowLeft, Trash2 } from 'lucide-react';
import { clearHistory, deleteRun, getHistory, getRun, getWorkflow } from '../api/workflows.js';
import CanvasNode from '../components/canvas/CanvasNode.jsx';
import ExecutionPanel from '../components/canvas/ExecutionPanel.jsx';
import Button from '../components/ui/Button.jsx';
import { useFeedback } from '../components/ui/Feedback.jsx';
import { NodeTypesProvider } from '../stores/NodeTypesContext.jsx';

const nodeTypes = { custom: CanvasNode };
const MODES = [
	['all', 'All runs'],
	['automatic', 'Automatic (webhook and schedule)'],
	['webhook', 'Webhook'],
	['schedule', 'Schedule'],
	['manual', 'Editor'],
];
const STATUSES = [
	['all', 'Any status'],
	['success', 'Success'],
	['error', 'Error'],
];

const duration = (run) => {
	const ms = new Date(run.finished_at) - new Date(run.started_at);
	if (!Number.isFinite(ms) || ms < 0) return '';
	return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`;
};

// The workflow as it was during the run. A click on a block shows its data in the panel below.
function RunCanvas({ run, selectedId, onSelect }) {
	const nodes = useMemo(
		() =>
			run.snapshot.nodes.map((node) => ({
				...node,
				selected: node.id === selectedId,
				draggable: false,
				data: { ...node.data, runActive: true, status: run.results[node.id]?.status || 'skipped' },
			})),
		[run, selectedId],
	);
	return (
		<div className="history-canvas">
			<NodeTypesProvider>
				<ReactFlow
					nodes={nodes}
					edges={run.snapshot.edges}
					nodeTypes={nodeTypes}
					nodesDraggable={false}
					nodesConnectable={false}
					elementsSelectable
					onNodeClick={(_, node) => onSelect(node.id)}
					colorMode="dark"
					fitView
				>
					<Background color="#2c3140" gap={22} />
					<Controls showInteractive={false} />
				</ReactFlow>
			</NodeTypesProvider>
		</div>
	);
}

export default function HistoryView() {
	const { id } = useParams();
	const [params, setParams] = useSearchParams();
	const feedback = useFeedback();
	const [name, setName] = useState('');
	const [mode, setMode] = useState('all');
	const [status, setStatus] = useState('all');
	const [list, setList] = useState({ runs: [], hasMore: false, total: 0, failed: 0 });
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState('');
	const [run, setRun] = useState(null);
	const [selectedId, setSelectedId] = useState(null);
	const selectedRunId = Number(params.get('run')) || null;

	const load = useCallback(
		async (before) => {
			setLoading(true);
			try {
				const result = await getHistory(id, { mode, status, before });
				setList((current) => ({ ...result, runs: before ? [...current.runs, ...result.runs] : result.runs }));
				setError('');
			} catch (err) {
				setError(err.message);
			} finally {
				setLoading(false);
			}
		},
		[id, mode, status],
	);

	useEffect(() => {
		getWorkflow(id)
			.then((workflow) => setName(workflow.name))
			.catch((err) => setError(err.message));
	}, [id]);

	useEffect(() => {
		load();
	}, [load]);

	useEffect(() => {
		setSelectedId(null);
		if (!selectedRunId) {
			setRun(null);
			return;
		}
		getRun(id, selectedRunId)
			.then(setRun)
			.catch((err) => {
				setRun(null);
				feedback.error(err.message);
			});
		// feedback is stable enough for this one-time load
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [id, selectedRunId]);

	const select = (runId) => setParams(runId ? { run: String(runId) } : {});

	const handleDelete = async (runId) => {
		try {
			await deleteRun(id, runId);
			if (runId === selectedRunId) select(null);
			load();
		} catch (err) {
			feedback.error(err.message);
		}
	};

	const handleClear = async () => {
		const ok = await feedback.confirm({
			title: 'Clear history?',
			message: 'All stored runs of this workflow will be deleted. The last editor run stays, because Run from here uses it.',
			confirmLabel: 'Clear',
		});
		if (!ok) return;
		try {
			await clearHistory(id);
			select(null);
			load();
		} catch (err) {
			feedback.error(err.message);
		}
	};

	return (
		<section className="history-page">
			<div className="page-head">
				<Link to={`/workflows/${id}`} className="btn btn-ghost btn-icon" aria-label="Back to the workflow">
					<ArrowLeft size={16} aria-hidden="true" />
				</Link>
				<h1>History{name ? `: ${name}` : ''}</h1>
				<select aria-label="Run type" value={mode} onChange={(e) => setMode(e.target.value)}>
					{MODES.map(([value, label]) => (
						<option key={value} value={value}>
							{label}
						</option>
					))}
				</select>
				<select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
					{STATUSES.map(([value, label]) => (
						<option key={value} value={value}>
							{label}
						</option>
					))}
				</select>
				<Button icon={Trash2} onClick={handleClear} disabled={list.total === 0}>
					Clear history
				</Button>
			</div>
			{error && (
				<p className="banner banner-error" role="alert">
					{error}
				</p>
			)}
			<p className="hint">
				{list.total} run(s) match. {list.failed} failed. Editor runs: the last 5 are kept. Automatic runs: the last 200 are kept.
			</p>

			{list.runs.length === 0 && !loading ? (
				<p className="muted">No runs match.</p>
			) : (
				<div className="history-table-wrap">
					<table className="history-table">
						<thead>
							<tr>
								<th scope="col">Run</th>
								<th scope="col">Status</th>
								<th scope="col">Type</th>
								<th scope="col">Started</th>
								<th scope="col">Time</th>
								<th scope="col">Blocks</th>
								<th scope="col">Error</th>
								<th scope="col">
									<span className="sr-only">Actions</span>
								</th>
							</tr>
						</thead>
						<tbody>
							{list.runs.map((item) => (
								<tr key={item.id} className={item.id === selectedRunId ? 'selected' : ''}>
									<td>
										<button type="button" className="link-button" onClick={() => select(item.id)}>
											#{item.id}
										</button>
									</td>
									<td>
										<span className={`runs-status runs-${item.status}`}>{item.status}</span>
									</td>
									<td>{item.mode === 'manual' ? 'editor' : item.mode}</td>
									<td>{new Date(item.started_at).toLocaleString()}</td>
									<td>{duration(item)}</td>
									<td>{item.blocks}</td>
									<td className="history-error" title={item.error || ''}>
										{item.error || ''}
									</td>
									<td>
										<Button size="sm" variant="ghost" icon={Trash2} aria-label={`Delete run ${item.id}`} onClick={() => handleDelete(item.id)} />
									</td>
								</tr>
							))}
						</tbody>
					</table>
				</div>
			)}
			{list.hasMore && (
				<Button loading={loading} onClick={() => load(list.runs[list.runs.length - 1].id)}>
					Load more
				</Button>
			)}

			{run && (
				<div className="history-detail">
					<h2>
						Run #{run.executionId} ({run.mode === 'manual' ? 'editor' : run.mode})
					</h2>
					{run.snapshot ? (
						<RunCanvas run={run} selectedId={selectedId} onSelect={setSelectedId} />
					) : (
						<p className="hint">The workflow copy of this run was not stored. The data of each block is still available below.</p>
					)}
					<ExecutionPanel execution={run} selectedNodeId={selectedId} />
				</div>
			)}
		</section>
	);
}
