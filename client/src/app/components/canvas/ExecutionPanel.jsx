import { useEffect, useState } from 'react';
import { AlertCircle, ChevronDown, ChevronRight, ChevronUp, Pin, PinOff, Terminal, Variable } from 'lucide-react';
import Button from '../ui/Button.jsx';

// Flattens the results in run order. Workflow blocks list the steps of their sub-workflow below them.
function flatten(execution, prefix = '', depth = 0) {
	const rows = [];
	const ordered = execution.order.map((id) => execution.results[id]);
	const skipped = Object.values(execution.results).filter((r) => r.status === 'skipped');
	for (const result of ordered.concat(skipped)) {
		const key = prefix + result.nodeId;
		rows.push({ key, depth, result });
		if (result.children) rows.push(...flatten(result.children, `${key}/`, depth + 1));
	}
	return rows;
}

const isObject = (value) => value !== null && typeof value === 'object';

function cellText(value) {
	if (value === undefined) return '';
	return isObject(value) ? JSON.stringify(value) : String(value);
}

function ItemsTable({ items }) {
	const columns = [];
	for (const item of items) {
		const json = isObject(item.json) ? item.json : { value: item.json };
		for (const key of Object.keys(json)) if (!columns.includes(key)) columns.push(key);
	}
	return (
		<div className="data-table-wrap">
			<table className="data-table">
				<thead>
					<tr>
						<th className="row-index" scope="col">
							#
						</th>
						{columns.map((column) => (
							<th key={column} scope="col">
								{column}
							</th>
						))}
					</tr>
				</thead>
				<tbody>
					{items.map((item, index) => {
						const json = isObject(item.json) ? item.json : { value: item.json };
						return (
							<tr key={index}>
								<td className="row-index">{index + 1}</td>
								{columns.map((column) => (
									<td key={column} title={cellText(json[column])}>
										{cellText(json[column])}
									</td>
								))}
							</tr>
						);
					})}
				</tbody>
			</table>
		</div>
	);
}

function JsonValue({ name, value, depth = 0 }) {
	const [open, setOpen] = useState(depth < 2);
	const label = name !== undefined && <span className="j-key">{name}: </span>;
	if (!isObject(value)) {
		const type = typeof value === 'string' ? 'j-string' : typeof value === 'number' ? 'j-number' : typeof value === 'boolean' ? 'j-bool' : 'j-null';
		return (
			<li>
				{label}
				<span className={type}>{typeof value === 'string' ? JSON.stringify(value) : String(value)}</span>
			</li>
		);
	}
	const entries = Object.entries(value);
	const array = Array.isArray(value);
	return (
		<li>
			<button type="button" className="j-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
				{open ? <ChevronDown size={12} aria-hidden="true" /> : <ChevronRight size={12} aria-hidden="true" />}
				{label}
				<span className="j-meta">{array ? `Array(${entries.length})` : `{${entries.length}}`}</span>
			</button>
			{open && (
				<ul>
					{entries.map(([key, child]) => (
						<JsonValue key={key} name={array ? Number(key) : key} value={child} depth={depth + 1} />
					))}
				</ul>
			)}
		</li>
	);
}

function JsonTree({ items }) {
	return (
		<div className="json-tree">
			<ul>
				{items.map((item, index) => (
					<JsonValue key={index} name={`item ${index + 1}`} value={item.json} />
				))}
			</ul>
		</div>
	);
}

function DataView({ items, view }) {
	return view === 'table' ? <ItemsTable items={items} /> : <JsonTree items={items} />;
}

const VARIABLES_KEY = '__variables';

function VariablesView({ variables }) {
	const changes = variables.changes || [];
	return (
		<div className="variables-view">
			<p className="port-title">Final values of this run</p>
			<div className="data-table-wrap">
				<table className="data-table">
					<thead>
						<tr>
							<th scope="col">Name</th>
							<th scope="col">Type</th>
							<th scope="col">Value</th>
						</tr>
					</thead>
					<tbody>
						{variables.values.map((item) => (
							<tr key={item.name}>
								<td>{item.name}</td>
								<td>{item.type}</td>
								<td>{cellText(item.value)}</td>
							</tr>
						))}
					</tbody>
				</table>
			</div>
			<p className="port-title">Changes</p>
			{changes.length === 0 ? (
				<p className="hint">No changes.</p>
			) : (
				<div className="data-table-wrap">
					<table className="data-table">
						<thead>
							<tr>
								<th scope="col">Block</th>
								<th scope="col">Variable</th>
								<th scope="col">Action</th>
								<th scope="col">Before</th>
								<th scope="col">After</th>
							</tr>
						</thead>
						<tbody>
							{changes.map((change, index) => (
								<tr key={index}>
									<td>{change.block}</td>
									<td>{change.name}</td>
									<td>{change.operation}</td>
									<td>{change.operation === 'declare' ? '' : cellText(change.before)}</td>
									<td>{cellText(change.after)}</td>
								</tr>
							))}
						</tbody>
					</table>
				</div>
			)}
			{variables.changesTruncated && <p className="hint">Only the first changes are shown.</p>}
		</div>
	);
}

export default function ExecutionPanel({ execution, selectedNodeId, pins = {}, onPin, onUnpin }) {
	const [manualKey, setManualKey] = useState(null);
	const [collapsed, setCollapsed] = useState(true);
	const [view, setView] = useState('table');
	const [side, setSide] = useState('output');

	// A new run opens the panel.
	useEffect(() => {
		if (execution && !execution.restored) {
			setCollapsed(false);
			setManualKey(null);
		}
	}, [execution]);

	const rows = execution ? flatten(execution) : [];
	const byKey = new Map(rows.map((row) => [row.key, row]));
	const variables = execution?.variables;
	const showVariables = Boolean(variables) && manualKey === VARIABLES_KEY;
	const activeKey =
		manualKey && byKey.has(manualKey) ? manualKey : byKey.has(selectedNodeId) ? selectedNodeId : rows[0]?.key;
	const active = showVariables ? null : byKey.get(activeKey)?.result;
	const activeIsChild = (byKey.get(activeKey)?.depth || 0) > 0;
	const ok = execution?.status === 'success';

	return (
		<section className={`execution-panel${collapsed ? '' : ' open'}`} aria-label="Execution output">
			<div className="execution-header">
				<Terminal size={14} aria-hidden="true" />
				<span className="title">Output</span>
				{execution ? (
					<>
						<span className={`badge ${ok ? 'badge-success' : 'badge-error'}`}>{execution.status}</span>
						{execution.error && <span className="error">{execution.error}</span>}
					</>
				) : (
					<span className="hint">Click "Run workflow" to see the output of each node.</span>
				)}
				<span className="spacer" />
				<Button
					variant="ghost"
					size="sm"
					icon={collapsed ? ChevronUp : ChevronDown}
					aria-label={collapsed ? 'Expand output panel' : 'Collapse output panel'}
					aria-expanded={!collapsed}
					onClick={() => setCollapsed(!collapsed)}
				/>
			</div>
			{!collapsed && execution && (
				<>
					<div className="execution-tabs" role="tablist" aria-label="Nodes">
						{rows.map(({ key, depth, result }) => (
							<button
								key={key}
								type="button"
								role="tab"
								aria-selected={!showVariables && key === activeKey}
								className="exec-tab"
								style={{ paddingLeft: 12 + depth * 12 }}
								onClick={() => setManualKey(key)}
							>
								<span className={`status-dot ${result.status}`} />
								{result.name}
								{result.pinned ? <span className="time">pinned</span> : result.reused && <span className="time">stored</span>}
								{result.status !== 'skipped' && !result.reused && !result.pinned && typeof result.durationMs === 'number' && (
									<span className="time">{result.durationMs} ms</span>
								)}
							</button>
						))}
						{variables && (
							<button type="button" role="tab" aria-selected={showVariables} className="exec-tab" onClick={() => setManualKey(VARIABLES_KEY)}>
								<Variable size={12} aria-hidden="true" />
								Variables
							</button>
						)}
					</div>
					<div className="execution-output" role="tabpanel">
						{showVariables && <VariablesView variables={variables} />}
						{active?.error && (
							<p className="banner banner-error" role="alert">
								<AlertCircle size={16} aria-hidden="true" />
								<span>
									<strong>Error in {active.name}:</strong> {active.error}
								</span>
							</p>
						)}
						{active && !active.error && (
							<>
								<div className="exec-meta">
									<div className="segmented" role="group" aria-label="Input or output">
										<button type="button" aria-pressed={side === 'input'} onClick={() => setSide('input')}>
											Input
										</button>
										<button type="button" aria-pressed={side === 'output'} onClick={() => setSide('output')}>
											Output
										</button>
									</div>
									{side === 'input' ? (
										<span>{(active.input || []).length} item(s) received</span>
									) : active.status === 'skipped' ? (
										<span>Skipped: no input data. The previous block sent no items to this block.</span>
									) : (
										<>
											<span>{active.items.length} item(s)</span>
											{active.pinned ? <span>Pinned output</span> : active.reused ? <span>Stored output</span> : <span>{active.durationMs} ms</span>}
											{active.tries > 1 && <span>Ran {active.tries} times</span>}
										</>
									)}
									{side === 'output' && active.warning && (
										<span className="runs-error">Failed and continued: {active.warning}</span>
									)}
									{side === 'output' && active.status === 'success' && !activeIsChild && (pins[active.nodeId] ? (
										<Button size="sm" icon={PinOff} onClick={() => onUnpin?.(active.nodeId)}>
											Unpin
										</Button>
									) : (
										<Button size="sm" icon={Pin} disabled={!active.outputs} onClick={() => onPin?.(active.nodeId)} title={active.outputs ? 'Use this output instead of running the block' : 'This output is too large to pin'}>
											Pin
										</Button>
									))}
									{(side === 'input' ? (active.input || []).length > 0 : active.status !== 'skipped' && active.items.length > 0) && (
										<div className="segmented" role="group" aria-label="Data view">
											<button type="button" aria-pressed={view === 'table'} onClick={() => setView('table')}>
												Table
											</button>
											<button type="button" aria-pressed={view === 'json'} onClick={() => setView('json')}>
												JSON
											</button>
										</div>
									)}
								</div>
								{side === 'input' ? (
									active.inputs ? (
										active.inputs.map((items, index) => (
											<div key={index}>
												<p className="port-title">
													Input {index + 1}: {items.length} item(s)
												</p>
												{items.length > 0 && <DataView items={items} view={view} />}
											</div>
										))
									) : (active.input || []).length === 0 ? (
										<p className="hint">This block received no items.</p>
									) : (
										<DataView items={active.input} view={view} />
									)
								) : active.status === 'skipped' ? null : active.outputs && Object.keys(active.outputs).length > 1 ? (
									Object.entries(active.outputs).map(([port, items]) => (
										<div key={port}>
											<p className="port-title">
												Output "{active.labels?.[port] || port}": {items.length} item(s)
											</p>
											{items.length > 0 && <DataView items={items} view={view} />}
										</div>
									))
								) : active.items.length === 0 ? (
									<p className="hint">No output items.</p>
								) : (
									<DataView items={active.items} view={view} />
								)}
							</>
						)}
					</div>
				</>
			)}
		</section>
	);
}
