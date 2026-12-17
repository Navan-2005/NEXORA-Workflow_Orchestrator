import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
	addEdge,
	Background,
	Controls,
	MiniMap,
	ReactFlow,
	ReactFlowProvider,
	useEdgesState,
	useNodesState,
	useReactFlow,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { getWorkflow } from '../../api/workflows.js';
import CanvasNode from './CanvasNode.jsx';
import SubFrame from './SubFrame.jsx';
import NodePanel from './NodePanel.jsx';
import AddPopup from './AddPopup.jsx';
import NodeSettings from './NodeSettings.jsx';
import ExecutionPanel from './ExecutionPanel.jsx';
import { useNodeTypes } from '../../stores/NodeTypesContext.jsx';
import { useFeedback } from '../ui/Feedback.jsx';
import { FALLBACK, portsOf, rulesOf } from '../../lib/ports.js';
import { inputSourcesOf, variablesFor } from '../../lib/inputs.js';

const nodeTypes = { custom: CanvasNode, frame: SubFrame };

const FRAME_PAD_X = 30;
const FRAME_PAD_TOP = 50;
const FRAME_PAD_BOTTOM = 30;
const NODE_WIDTH = 230;
const NODE_HEIGHT = 70;
const FRAME_GAP = 70;

const prefixOf = (blockId) => `sub:${blockId}:`;

// The copy of a workflow that a Workflow block keeps is stored in this plain form.
const plainNode = (node, offset = { x: 0, y: 0 }) => ({
	id: node.id,
	type: 'custom',
	position: { x: Math.round(node.position.x - offset.x), y: Math.round(node.position.y - offset.y) },
	data: {
		label: node.data?.label,
		nodeType: node.data?.nodeType,
		params: node.data?.params || {},
		...(node.data?.settings && { settings: node.data.settings }),
		...(node.data?.embedded && { embedded: node.data.embedded }),
	},
});
const plainEdge = (edge) => ({
	id: edge.id,
	source: edge.source,
	target: edge.target,
	sourceHandle: edge.sourceHandle ?? null,
	targetHandle: edge.targetHandle ?? null,
});
const plainGraph = (graph) => ({
	nodes: (graph?.nodes || []).map((node) => plainNode(node)),
	edges: (graph?.edges || []).map(plainEdge),
});

function splitSub(blockId, nodes, edges, offset) {
	const prefix = prefixOf(blockId);
	return {
		nodes: nodes
			.filter((node) => node.data?.subOf === blockId && !node.data.isFrame)
			.map((node) => plainNode({ ...node, id: node.id.slice(prefix.length) }, offset)),
		edges: edges
			.filter((edge) => edge.data?.subOf === blockId)
			.map((edge) =>
				plainEdge({
					...edge,
					id: edge.id.slice(prefix.length),
					source: edge.source.slice(prefix.length),
					target: edge.target.slice(prefix.length),
				}),
			),
	};
}

async function copyOfWorkflow(workflowId) {
	const workflow = await getWorkflow(workflowId);
	return { name: workflow.name, sourceId: workflowId, ...plainGraph(workflow.data) };
}

function Canvas({ initialNodes, initialEdges, graphRef, execution, running = false, onRunFrom, pins = {}, triggers = [], webhookTools, onPin, onUnpin }) {
	const { getNodeType } = useNodeTypes();
	const feedback = useFeedback();
	const [nodes, setNodes, onNodesChange] = useNodesState(initialNodes);
	const [edges, setEdges, onEdgesChange] = useEdgesState(initialEdges);
	const [notice, setNotice] = useState('');
	// The open add popup: the source block and output, the screen position, and the drop point if any.
	const [adder, setAdder] = useState(null);
	const { screenToFlowPosition } = useReactFlow();
	const counter = useRef(initialNodes.length);
	const nodesRef = useRef(nodes);
	const edgesRef = useRef(edges);
	nodesRef.current = nodes;
	edgesRef.current = edges;

	const selectedNode = nodes.find((node) => node.selected && !node.data?.isFrame);

	useEffect(() => {
		if (notice) feedback.error(notice);
	}, [notice]);

	const removeExpanded = useCallback(
		(blockId) => {
			setNodes((current) => current.filter((node) => node.data?.subOf !== blockId));
			setEdges((current) => current.filter((edge) => edge.data?.subOf !== blockId));
		},
		[setNodes, setEdges],
	);

	// A Workflow block that was deleted takes its expanded blocks with it.
	useEffect(() => {
		const ids = new Set(nodes.map((node) => node.id));
		const owners = new Set(nodes.map((node) => node.data?.subOf).filter(Boolean));
		for (const blockId of owners) {
			if (!ids.has(blockId)) removeExpanded(blockId);
		}
	}, [nodes, removeExpanded]);

	// Edits made inside the expanded frame go back into the copy that the block stores.
	const collapse = useCallback(
		(blockId) => {
			const frame = nodesRef.current.find((node) => node.id === `frame:${blockId}`);
			if (!frame) return;
			const graph = splitSub(blockId, nodesRef.current, edgesRef.current, frame.data.offset);
			setNodes((current) =>
				current
					.filter((node) => node.data?.subOf !== blockId)
					.map((node) =>
						node.id === blockId
							? { ...node, data: { ...node.data, embedded: { ...node.data.embedded, ...graph } } }
							: node,
					),
			);
			setEdges((current) => current.filter((edge) => edge.data?.subOf !== blockId));
		},
		[setNodes, setEdges],
	);

	const expand = useCallback(
		async (blockId) => {
			const block = nodesRef.current.find((node) => node.id === blockId);
			try {
				let embedded = block?.data?.embedded;
				if (!embedded) {
					const workflowId = block?.data?.params?.workflowId;
					if (!workflowId) {
						setNotice('Select a workflow in the block settings first.');
						return;
					}
					// Older blocks only point to a workflow, so the copy is made now.
					embedded = await copyOfWorkflow(workflowId);
					setNodes((current) =>
						current.map((node) =>
							node.id === blockId ? { ...node, data: { ...node.data, embedded } } : node,
						),
					);
				}
				const xs = embedded.nodes.map((node) => node.position.x);
				const ys = embedded.nodes.map((node) => node.position.y);
				const offset = {
					x: FRAME_PAD_X - (xs.length ? Math.min(...xs) : 0),
					y: FRAME_PAD_TOP - (ys.length ? Math.min(...ys) : 0),
				};
				const prefix = prefixOf(blockId);
				const frame = {
					id: `frame:${blockId}`,
					type: 'frame',
					position: { x: 0, y: 0 },
					selectable: false,
					draggable: false,
					deletable: false,
					data: { subOf: blockId, isFrame: true, title: `${embedded.name} (copy)`, offset },
				};
				const children = embedded.nodes.map((node) => ({
					id: prefix + node.id,
					type: 'custom',
					parentId: frame.id,
					position: { x: node.position.x + offset.x, y: node.position.y + offset.y },
					data: { ...node.data, subOf: blockId },
				}));
				const childEdges = embedded.edges.map((edge) => ({
					...edge,
					id: prefix + edge.id,
					source: prefix + edge.source,
					target: prefix + edge.target,
					data: { subOf: blockId },
				}));
				setNodes((current) =>
					current.some((node) => node.id === frame.id) ? current : [...current, frame, ...children],
				);
				setEdges((current) => current.concat(childEdges));
				setNotice('');
			} catch (error) {
				setNotice(error.message);
			}
		},
		[setNodes, setEdges],
	);

	// The page reads the latest graph from graphRef. Expanded blocks are written back into their Workflow block.
	graphRef.current = {
		nodes: nodes
			.filter((node) => !node.data?.subOf)
			.map((node) => {
				const frame = nodes.find((other) => other.id === `frame:${node.id}`);
				if (!frame) return node;
				const graph = splitSub(node.id, nodes, edges, frame.data.offset);
				return { ...node, data: { ...node.data, embedded: { ...node.data.embedded, ...graph } } };
			}),
		edges: edges.filter((edge) => !edge.data?.subOf),
	};

	// Run status is only for display, so it is not stored in the saved nodes.
	const displayNodes = useMemo(() => {
		const byId = new Map(nodes.map((node) => [node.id, node]));
		return nodes.map((node) => {
			const subOf = node.data?.subOf;
			if (node.data?.isFrame) {
				const block = byId.get(subOf);
				const kids = nodes.filter((child) => child.parentId === node.id);
				const width = Math.max(260, ...kids.map((kid) => kid.position.x + NODE_WIDTH)) + FRAME_PAD_X;
				const height = Math.max(120, ...kids.map((kid) => kid.position.y + NODE_HEIGHT)) + FRAME_PAD_BOTTOM;
				return {
					...node,
					position: { x: block?.position.x ?? 0, y: (block?.position.y ?? 0) + FRAME_GAP },
					style: { width, height },
				};
			}
			if (subOf) {
				const rawId = node.id.slice(prefixOf(subOf).length);
				const status = execution?.results[subOf]?.children?.results[rawId]?.status;
				const subStatus = running ? 'running' : status;
				return { ...node, data: { ...node.data, status: subStatus, runActive: !!(running || execution) } };
			}
			const status = running ? 'running' : execution?.results[node.id]?.status;
			const data = { ...node.data, runActive: !!(running || execution) };
			if (status) data.status = status;
			if (!running && execution?.results[node.id]?.reused) data.reused = true;
			if (pins?.[node.id]) data.pinned = true;
			if (onRunFrom && !running) data.onRunFrom = () => onRunFrom(node.id);
			if (!running) {
				const used = new Set(edges.filter((edge) => edge.source === node.id).map((edge) => edge.sourceHandle ?? ''));
				const definition = getNodeType(node.data?.nodeType);
				const outputs = portsOf(definition, { ...definition?.params, ...node.data?.params });
				const keys = outputs.length > 1 ? outputs : [''];
				data.freeOutputs = keys.filter((key) => !used.has(key));
				data.onAdd = (handleId, rect) =>
					setAdder({ source: node.id, handle: handleId, x: rect.right + 8, y: rect.top });
			}
			if (node.data?.nodeType === 'subworkflow') {
				data.expanded = byId.has(`frame:${node.id}`);
				data.onToggleExpand = () => (data.expanded ? collapse(node.id) : expand(node.id));
			}
			return { ...node, data };
		});
	}, [nodes, edges, execution, running, expand, collapse, onRunFrom, pins, getNodeType]);

	const inputSources = useMemo(
		() => (selectedNode ? inputSourcesOf(selectedNode.id, nodes, edges, execution, pins) : []),
		[selectedNode, nodes, edges, execution, pins],
	);
	const variables = useMemo(() => (selectedNode ? variablesFor(selectedNode.id, nodes) : []), [selectedNode, nodes]);

	// A new block goes into an expanded copy when it is dropped inside the frame or when a block of that copy is selected.
	const createNode = useCallback(
		(item, position, owner) => {
			counter.current += 1;
			const rawId = `node_${Date.now()}_${counter.current}`;
			const data = { label: item.label, nodeType: item.type, params: { ...item.params } };
			const current = nodesRef.current;
			if (!owner && position.dropped) {
				for (const frame of current.filter((node) => node.data?.isFrame)) {
					const block = current.find((node) => node.id === frame.data.subOf);
					const kids = current.filter((kid) => kid.parentId === frame.id);
					const left = block?.position.x ?? 0;
					const top = (block?.position.y ?? 0) + FRAME_GAP;
					const width = Math.max(260, ...kids.map((kid) => kid.position.x + NODE_WIDTH)) + FRAME_PAD_X;
					const height = Math.max(120, ...kids.map((kid) => kid.position.y + NODE_HEIGHT)) + FRAME_PAD_BOTTOM;
					if (position.x >= left && position.x <= left + width && position.y >= top && position.y <= top + height) {
						owner = frame.data.subOf;
						break;
					}
				}
			}
			const frame = owner && current.find((node) => node.id === `frame:${owner}`);
			if (frame) {
				const block = current.find((node) => node.id === owner);
				const kids = current.filter((kid) => kid.parentId === frame.id);
				const relative = position.dropped
					? { x: position.x - block.position.x, y: position.y - block.position.y - FRAME_GAP }
					: {
							x: FRAME_PAD_X + kids.length * 30,
							y: FRAME_PAD_TOP + kids.length * 30,
						};
				setNodes((all) =>
					all.concat({
						id: prefixOf(owner) + rawId,
						type: 'custom',
						parentId: frame.id,
						position: { x: Math.max(0, relative.x), y: Math.max(0, relative.y) },
						data: { ...data, subOf: owner },
					}),
				);
				return;
			}
			setNodes((all) =>
				all.concat({ id: rawId, type: 'custom', position: { x: position.x, y: position.y }, data }),
			);
		},
		[setNodes],
	);

	const updateNodeData = useCallback(
		(id, changes) => {
			const target = nodesRef.current.find((node) => node.id === id);
			const isBlock = target?.data?.nodeType === 'subworkflow';
			const newWorkflowId = changes.params?.workflowId;
			const picked = isBlock && changes.params && newWorkflowId !== target.data.params?.workflowId;

			if (picked) {
				removeExpanded(id);
				// The block gets its own copy, so later edits do not change the original workflow.
				if (newWorkflowId) {
					copyOfWorkflow(newWorkflowId)
						.then((embedded) =>
							setNodes((current) =>
								current.map((node) =>
									node.id === id && node.data.params?.workflowId === newWorkflowId
										? { ...node, data: { ...node.data, embedded } }
										: node,
								),
							),
						)
						.catch((error) => setNotice(error.message));
				}
			}
			setNodes((current) =>
				current.map((node) => {
					if (node.id !== id) return node;
					const data = { ...node.data, ...changes };
					if (picked) delete data.embedded;
					return { ...node, data };
				}),
			);
			// A removed Switch rule has no output any more, so its connections are removed.
			if (target?.data?.nodeType === 'switch' && changes.params) {
				const kept = new Set([...rulesOf(changes.params).map((rule) => rule.id), FALLBACK]);
				setEdges((current) => current.filter((edge) => edge.source !== id || !edge.sourceHandle || kept.has(edge.sourceHandle)));
			}
		},
		[setNodes, setEdges, removeExpanded],
	);

	const onConnect = useCallback(
		(params) => {
			const sourceOwner = nodesRef.current.find((node) => node.id === params.source)?.data?.subOf;
			const targetOwner = nodesRef.current.find((node) => node.id === params.target)?.data?.subOf;
			// Blocks from different workflows cannot be wired together.
			if (sourceOwner !== targetOwner) {
				setNotice('Blocks from different workflows cannot be connected.');
				return;
			}
			setEdges((current) => addEdge(sourceOwner ? { ...params, data: { subOf: sourceOwner } } : params, current));
		},
		[setEdges],
	);

	const onDrop = (event) => {
		event.preventDefault();
		const type = event.dataTransfer.getData('application/node-type');
		if (!type) return;
		const definition = getNodeType(type);
		if (!definition) return;
		const point = screenToFlowPosition({ x: event.clientX, y: event.clientY });
		createNode(definition, { ...point, dropped: true });
	};

	const addAtOffset = (item) =>
		createNode(
			item,
			{ x: 120 + counter.current * 30, y: 100 + counter.current * 30 },
			selectedNode?.data?.subOf,
		);

	// The new block goes to the right of its source, or to the drop point. It moves down while the spot is taken.
	const addAfter = (item) => {
		const { source, handle, point } = adder;
		setAdder(null);
		const from = nodesRef.current.find((node) => node.id === source);
		if (!from) return;
		counter.current += 1;
		const id = `node_${Date.now()}_${counter.current}`;
		const taken = nodesRef.current.filter((node) => !node.parentId && !node.data?.isFrame);
		const position = point ? { ...point } : { x: from.position.x + NODE_WIDTH + 70, y: from.position.y };
		while (
			taken.some(
				(node) =>
					Math.abs(node.position.x - position.x) < NODE_WIDTH && Math.abs(node.position.y - position.y) < NODE_HEIGHT + 10,
			)
		) {
			position.y += NODE_HEIGHT + 30;
		}
		const data = { label: item.label, nodeType: item.type, params: { ...item.params } };
		setNodes((all) =>
			all
				.map((node) => (node.selected ? { ...node, selected: false } : node))
				.concat({ id, type: 'custom', position, selected: true, data }),
		);
		setEdges((all) =>
			addEdge({ id: `e_${source}_${handle ?? 'out'}_${id}`, source, sourceHandle: handle, target: id }, all),
		);
	};

	// A connection that is dropped on empty canvas opens the same popup.
	const onConnectEnd = (event, state) => {
		if (state.isValid || state.fromHandle?.type !== 'source') return;
		const from = nodesRef.current.find((node) => node.id === state.fromNode?.id);
		if (!from || from.data?.subOf || running) return;
		const used = edgesRef.current.some(
			(edge) => edge.source === from.id && (edge.sourceHandle ?? null) === (state.fromHandle.id ?? null),
		);
		if (used) return;
		const pointer = event.changedTouches?.[0] ?? event;
		const point = screenToFlowPosition({ x: pointer.clientX, y: pointer.clientY });
		setAdder({ source: from.id, handle: state.fromHandle.id ?? null, point, x: pointer.clientX, y: pointer.clientY });
	};

	const deleteNode = (id) => {
		setNodes((current) => current.filter((node) => node.id !== id));
		setEdges((current) => current.filter((edge) => edge.source !== id && edge.target !== id));
	};

	const deselect = () => setNodes((current) => current.map((node) => (node.selected ? { ...node, selected: false } : node)));

	return (
		<div className="editor">
			<div className="editor-main">
				<NodePanel onAdd={addAtOffset} />
				<div className="canvas" onDrop={onDrop} onDragOver={(e) => e.preventDefault()}>
					<ReactFlow
						nodes={displayNodes}
						edges={edges}
						nodeTypes={nodeTypes}
						onNodesChange={onNodesChange}
						onEdgesChange={onEdgesChange}
						onConnect={onConnect}
						onConnectEnd={onConnectEnd}
						deleteKeyCode={['Backspace', 'Delete']}
						colorMode="dark"
						fitView
					>
						<Background color="#2c3140" gap={22} />
						<Controls />
						<MiniMap
							pannable
							zoomable
							nodeColor={(node) => getNodeType(node.data?.nodeType)?.color || '#7b8294'}
							nodeStrokeWidth={0}
						/>
					</ReactFlow>
				</div>
				<NodeSettings
					node={selectedNode}
					onChange={updateNodeData}
					onDelete={deleteNode}
					onClose={deselect}
					onRunFrom={selectedNode && !selectedNode.data?.subOf && !running ? () => onRunFrom?.(selectedNode.id) : undefined}
					pin={selectedNode && !selectedNode.data?.subOf ? pins[selectedNode.id] || null : undefined}
					onPin={onPin}
					onUnpin={onUnpin}
					trigger={selectedNode ? triggers.find((item) => item.nodeId === selectedNode.id) : undefined}
					webhookTools={webhookTools}
					inputSources={inputSources}
					variables={variables}
				/>
			</div>
			<ExecutionPanel execution={execution} selectedNodeId={selectedNode?.id} pins={pins} onPin={onPin} onUnpin={onUnpin} />
			{adder && <AddPopup x={adder.x} y={adder.y} onPick={addAfter} onClose={() => setAdder(null)} />}
		</div>
	);
}

export default function WorkflowCanvas(props) {
	return (
		<ReactFlowProvider>
			<Canvas {...props} />
		</ReactFlowProvider>
	);
}
