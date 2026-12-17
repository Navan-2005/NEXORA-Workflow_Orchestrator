import { useEffect } from 'react';
import { Handle, Position, useUpdateNodeInternals } from '@xyflow/react';
import { ChevronDown, ChevronRight, Pin, Play, Plus } from 'lucide-react';
import { useNodeTypes } from '../../stores/NodeTypesContext.jsx';
import { iconOf } from '../../lib/nodeMeta.js';
import { portLabelsOf, portsOf } from '../../lib/ports.js';

const STATUS_LABELS = { idle: 'Idle', running: 'Running', success: 'Success', error: 'Error', skipped: 'Skipped' };

export default function CanvasNode({ id, data, selected }) {
	const { getNodeType } = useNodeTypes();
	const updateNodeInternals = useUpdateNodeInternals();
	const definition = getNodeType(data.nodeType);
	const color = definition?.color || '#7b8294';
	const params = { ...definition?.params, ...data.params };
	const outputs = portsOf(definition, params);
	const labels = portLabelsOf(definition, params);
	const hasInput = (definition?.inputs ?? 1) > 0;
	const inputCount = definition?.inputs ?? 1;
	const Icon = iconOf(definition);
	const multi = outputs.length > 1;
	// The badge shows after a run starts. Blocks without a result are idle.
	const status = data.status || (data.runActive ? 'idle' : null);

	// The canvas must measure the output handles again when the ports change.
	const portKey = outputs.join('|');
	useEffect(() => {
		updateNodeInternals(id);
	}, [id, portKey, updateNodeInternals]);

	// Only an output without a connection gets the add button.
	const addButton = (handleId, top) =>
		data.onAdd &&
		data.freeOutputs?.includes(handleId ?? '') && (
			<span className="node-add nodrag nopan" style={top ? { top } : undefined}>
				<span className="node-add-line" aria-hidden="true" />
				<button
					type="button"
					className="node-add-button"
					title="Add a block after this output"
					aria-label={`Add a block after ${data.label}`}
					onClick={(event) => {
						event.stopPropagation();
						data.onAdd(handleId ?? null, event.currentTarget.getBoundingClientRect());
					}}
				>
					<Plus size={14} aria-hidden="true" />
				</button>
			</span>
		);

	return (
		<div
			className={`canvas-node${selected ? ' selected' : ''}${multi ? ' multi' : ''}${inputCount > 1 ? ' multi-in' : ''}${status ? ` run-${status}` : ''}`}
			style={{ '--c': color, '--outs': outputs.length }}
		>
			{hasInput &&
				(inputCount > 1 ? (
					Array.from({ length: inputCount }, (_, index) => {
						const top = `${((index + 1) * 100) / (inputCount + 1)}%`;
						return (
							<span key={index}>
								<Handle type="target" id={`input${index + 1}`} position={Position.Left} style={{ top }} />
								<span className="handle-label handle-label-in" style={{ top }}>
									{index + 1}
								</span>
							</span>
						);
					})
				) : (
					<Handle type="target" position={Position.Left} />
				))}
			<span className="icon-tile">
				<Icon size={18} aria-hidden="true" />
			</span>
			<span className="canvas-node-text">
				<span className="canvas-node-title" title={data.label}>
					{data.label}
				</span>
				<span className="canvas-node-subtitle">{definition?.label || data.nodeType}</span>
			</span>
			{status && (
				<span className={`badge node-status badge-${status}`}>
					{data.pinned && status === 'success' ? 'Pinned' : data.reused && status === 'success' ? 'Stored' : STATUS_LABELS[status] || status}
				</span>
			)}
			{data.pinned && (
				<span className="node-pin" title="Pinned data: this block does not run">
					<Pin size={12} aria-hidden="true" />
				</span>
			)}
			{data.onRunFrom && (
				<button
					type="button"
					className="btn btn-secondary btn-icon btn-sm node-run nodrag nopan"
					title="Run from here"
					aria-label={`Run from ${data.label}`}
					onClick={(event) => {
						event.stopPropagation();
						data.onRunFrom();
					}}
				>
					<Play size={12} aria-hidden="true" />
				</button>
			)}
			{data.nodeType === 'subworkflow' && data.onToggleExpand && (
				<button
					type="button"
					className="btn btn-ghost btn-icon btn-sm expand-button nodrag nopan"
					title={data.expanded ? 'Collapse' : 'Expand'}
					aria-label={data.expanded ? 'Collapse workflow copy' : 'Expand workflow copy'}
					aria-expanded={!!data.expanded}
					onClick={() => data.onToggleExpand?.()}
				>
					{data.expanded ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
				</button>
			)}
			{!multi ? (
				<>
					<Handle type="source" position={Position.Right} />
					{addButton(null)}
				</>
			) : (
				outputs.map((output, index) => {
					const top = `${((index + 1) * 100) / (outputs.length + 1)}%`;
					return (
						<span key={output}>
							<Handle type="source" id={output} position={Position.Right} style={{ top }} />
							{addButton(output, top)}
							<span className="handle-label" style={{ top }}>
								{labels[output] || output}
							</span>
						</span>
					);
				})
			)}
		</div>
	);
}
