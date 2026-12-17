import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, History, Play, Save } from 'lucide-react';
import {
	executeWorkflow,
	getAutomaticRuns,
	getLatestExecution,
	getRun,
	getTriggers,
	getWorkflow,
	pinNode,
	setWorkflowActive,
	unpinNode,
	updateWorkflow,
} from '../api/workflows.js';
import WorkflowCanvas from '../components/canvas/WorkflowCanvas.jsx';
import Button from '../components/ui/Button.jsx';
import Modal from '../components/ui/Modal.jsx';
import { useFeedback } from '../components/ui/Feedback.jsx';
import Toggle from '../components/ui/Toggle.jsx';
import { NodeTypesProvider } from '../stores/NodeTypesContext.jsx';

const SIDE_EFFECT_TYPES = new Set(['email', 'emailjs', 'subworkflow']);

const hasSideEffect = (node) =>
	SIDE_EFFECT_TYPES.has(node.data.nodeType) ||
	(node.data.nodeType === 'http' && String(node.data.params?.method || 'GET').toUpperCase() !== 'GET');

export default function WorkflowView() {
	const { id } = useParams();
	const [workflow, setWorkflow] = useState(null);
	const [name, setName] = useState('');
	const [error, setError] = useState('');
	const [execution, setExecution] = useState(null);
	const [running, setRunning] = useState(false);
	const [saving, setSaving] = useState(false);
	const [pins, setPins] = useState({});
	const [active, setActive] = useState(false);
	const [triggers, setTriggers] = useState([]);
	const [runs, setRuns] = useState(null);
	const [switching, setSwitching] = useState(false);
	const [runError, setRunError] = useState(null);
	const graphRef = useRef({ nodes: [], edges: [] });
	const feedback = useFeedback();

	const loadTriggers = () => getTriggers(id).then(setTriggers).catch(() => {});

	// The server runs the saved version, so the current graph is saved before the workflow turns on.
	const handleActive = async (next) => {
		setSwitching(true);
		try {
			if (next) {
				const { nodes, edges } = graphRef.current;
				await updateWorkflow(id, { name, data: { nodes, edges } });
			}
			const result = await setWorkflowActive(id, next);
			setActive(result.active);
			await loadTriggers();
			feedback.success(next ? 'Workflow is active. It starts from its Webhook or Schedule block.' : 'Workflow is inactive.');
		} catch (err) {
			feedback.error(err.message);
		} finally {
			setSwitching(false);
		}
	};

	const toggleRuns = async () => {
		if (runs) return setRuns(null);
		try {
			setRuns(await getAutomaticRuns(id));
		} catch (err) {
			feedback.error(err.message);
		}
	};

	const openRun = async (runId) => {
		try {
			setExecution(await getRun(id, runId));
			setRuns(null);
		} catch (err) {
			feedback.error(err.message);
		}
	};

	// outputs is optional. Without it, the output of the last run is pinned.
	const handlePin = async (nodeId, outputs) => {
		try {
			setPins(await pinNode(id, nodeId, outputs));
			feedback.success('Output pinned. The block will not run until you unpin it.');
		} catch (err) {
			feedback.error(err.message);
		}
	};

	const handleUnpin = async (nodeId) => {
		try {
			setPins(await unpinNode(id, nodeId));
		} catch (err) {
			feedback.error(err.message);
		}
	};

	// startNodeId: run from this block. The blocks before it use their stored output when it is still valid.
	const handleRun = async (startNodeId) => {
		const { nodes, edges } = graphRef.current;
		const graph = {
			nodes: nodes.map(({ id: nodeId, data }) => ({
				id: nodeId,
				data: { label: data.label, nodeType: data.nodeType, params: data.params, settings: data.settings, embedded: data.embedded },
			})),
			edges: edges.map(({ source, target, sourceHandle }) => ({ source, target, sourceHandle })),
		};
		setRunning(true);
		try {
			if (startNodeId) {
				const plan = await executeWorkflow(id, { ...graph, startNodeId, dryRun: true });
				const risky = plan.willRun
					.filter((item) => item.upstream)
					.map((item) => nodes.find((node) => node.id === item.nodeId))
					.filter((node) => node && hasSideEffect(node));
				if (risky.length > 0) {
					const ok = await feedback.confirm({
						title: 'Run blocks again?',
						message: `These blocks have no valid stored output and will run again: ${risky
							.map((node) => node.data.label)
							.join(', ')}. They can send data or emails a second time.`,
						confirmLabel: 'Run',
						danger: false,
					});
					if (!ok) return;
				}
			}
			const result = await executeWorkflow(id, startNodeId ? { ...graph, startNodeId } : graph);
			setExecution(result);
			if (startNodeId && result.results?.[startNodeId]?.status === 'skipped') {
				feedback.error(
					'This block has no input data, so it did not run. Its parent sent data to another output, or has no data. Run the whole workflow, or pin data on the parent block.',
				);
			} else if (result.status === 'success') {
				const warned = Object.values(result.results || {}).filter((item) => item.warning);
				if (warned.length > 0) feedback.success(`Workflow ran. ${warned.length} block(s) failed and continued. See the output panel.`);
				else feedback.success('Workflow ran.');
			} else {
				const failedBlock = Object.values(result.results || {}).find((item) => item.status === 'error');
				setRunError({ block: failedBlock?.name, message: failedBlock?.error || result.error || 'The run failed.' });
			}
		} catch (err) {
			feedback.error(err.message);
		} finally {
			setRunning(false);
		}
	};

	useEffect(() => {
		getWorkflow(id)
			.then((result) => {
				setWorkflow(result);
				setPins(result.pin_data || {});
				setActive(!!result.active);
				setName(result.name);
			})
			.catch((err) => setError(err.message));
		loadTriggers();
		// The last run stays available, so a run can start from a middle block after a reload.
		getLatestExecution(id)
			.then((run) => run && setExecution({ ...run, restored: true }))
			.catch(() => {});
	}, [id]);

	const handleSave = async () => {
		setSaving(true);
		const { nodes, edges } = graphRef.current;
		try {
			await updateWorkflow(id, { name, data: { nodes, edges } });
			feedback.success(active ? 'Workflow saved. The active workflow now uses this version.' : 'Workflow saved.');
			loadTriggers();
		} catch (err) {
			feedback.error(err.message);
		} finally {
			setSaving(false);
		}
	};

	if (!workflow) {
		return error ? <p className="banner banner-error">{error}</p> : <p className="center">Loading...</p>;
	}

	return (
		<section className="editor-page">
			<div className="editor-toolbar">
				<Link to="/workflows" className="btn btn-ghost btn-icon" aria-label="Back to workflows">
					<ArrowLeft size={16} aria-hidden="true" />
				</Link>
				<input
					className="name-input"
					aria-label="Workflow name"
					value={name}
					onChange={(e) => setName(e.target.value)}
				/>
				<span className="spacer" />
				<div className="runs-menu">
					<Button icon={History} onClick={toggleRuns}>
						Automatic runs
					</Button>
					{runs && (
						<div className="runs-list" role="dialog" aria-label="Automatic runs">
							{runs.length === 0 ? (
								<p className="hint">No automatic runs yet.</p>
							) : (
								runs.map((run) => (
									<button
										type="button"
										key={run.id}
										className="runs-row"
										title={run.error || 'Open this run'}
										onClick={() => openRun(run.id)}
									>
										<span className={`runs-status runs-${run.status}`}>{run.status}</span>
										<span>{run.mode}</span>
										<span className="runs-time">{new Date(run.started_at).toLocaleString()}</span>
									</button>
								))
							)}
						</div>
					)}
				</div>
				<Toggle checked={active} onChange={handleActive} disabled={switching || running} label={active ? 'Active' : 'Inactive'} />
				<Button icon={Save} onClick={handleSave} loading={saving} disabled={running}>
					Save
				</Button>
				<Button variant="primary" icon={Play} onClick={() => handleRun()} loading={running} disabled={saving}>
					{running ? 'Running...' : 'Run workflow'}
				</Button>
			</div>
			<NodeTypesProvider>
				<WorkflowCanvas
					initialNodes={workflow.data?.nodes || []}
					initialEdges={workflow.data?.edges || []}
					graphRef={graphRef}
					execution={execution}
					running={running}
					onRunFrom={handleRun}
					pins={pins}
					triggers={triggers}
					onPin={handlePin}
					onUnpin={handleUnpin}
				/>
			</NodeTypesProvider>
			{runError && (
				<Modal
					title="Workflow failed"
					width={460}
					onClose={() => setRunError(null)}
					footer={
						<Button variant="primary" onClick={() => setRunError(null)} data-autofocus>
							Close
						</Button>
					}
				>
					<p className="modal-text">
						{runError.block ? <strong>{runError.block}: </strong> : null}
						{runError.message}
					</p>
					<p className="hint">The Output panel shows the input and output of each block. You can retry from one block with Run from here.</p>
				</Modal>
			)}
		</section>
	);
}
