import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useParams } from 'react-router-dom';
import { ChevronDown, ChevronRight, PanelRightClose, PanelRightOpen, Pin, PinOff, Play, Plus, Trash2, X } from 'lucide-react';
import PinDataModal from './PinDataModal.jsx';
import { listCredentials } from '../../api/credentials.js';
import CredentialModal from '../credentials/CredentialModal.jsx';
import { getWorkflows } from '../../api/workflows.js';
import { useNodeTypes } from '../../stores/NodeTypesContext.jsx';
import { iconOf } from '../../lib/nodeMeta.js';
import Button from '../ui/Button.jsx';
import Field from '../ui/Field.jsx';

const MIN_WIDTH = 300;
const MAX_WIDTH = 640;

// Fields that most users never change go into the "Options" section.
const RARE_FIELDS = {
	http: ['headers', 'body', 'timeout'],
	loop: ['maxRounds'],
	webhook: ['sampleData'],
};

// These fields must have a value.
const REQUIRED_FIELDS = {
	http: ['url'],
	email: ['to'],
	emailjs: ['serviceId', 'templateId'],
	subworkflow: ['workflowId'],
};

// Code fields do not read expressions.
const NO_EXPRESSION = ['code', 'sampleData'];

function WorkflowSelect({ value, onChange }) {
	const { id } = useParams();
	const [workflows, setWorkflows] = useState([]);

	useEffect(() => {
		getWorkflows()
			.then((list) => setWorkflows(list.filter((item) => String(item.id) !== id)))
			.catch(() => setWorkflows([]));
	}, [id]);

	return (
		<select value={value || ''} onChange={(e) => onChange(e.target.value)}>
			<option value="">Select a workflow…</option>
			{workflows.map((item) => (
				<option key={item.id} value={String(item.id)}>
					{item.name}
				</option>
			))}
		</select>
	);
}

// Lists the credentials of the user for one type. The block stores only the credential id.
// Credentials are created and edited here, in the settings of the block that needs them.
const NEW_CREDENTIAL = '__new__';

function CredentialSelect({ credentialType, value, onChange }) {
	const [credentials, setCredentials] = useState([]);
	const [dialog, setDialog] = useState(null);

	const load = () =>
		listCredentials()
			.then((list) => setCredentials(list.filter((item) => item.type === credentialType)))
			.catch(() => setCredentials([]));

	useEffect(() => {
		load();
	}, [credentialType]);

	const close = () => setDialog(null);
	const selected = credentials.some((item) => String(item.id) === String(value));

	return (
		<div className="credential-picker">
			<select
				value={selected ? String(value) : ''}
				onChange={(e) => (e.target.value === NEW_CREDENTIAL ? setDialog({ id: null }) : onChange(e.target.value))}
			>
				<option value="">None (use the server settings)</option>
				{credentials.map((item) => (
					<option key={item.id} value={String(item.id)}>
						{item.name}
					</option>
				))}
				<option value={NEW_CREDENTIAL}>+ Create new credential</option>
			</select>
			{selected && (
				<Button size="sm" onClick={() => setDialog({ id: value })}>
					Edit credential
				</Button>
			)}
			{dialog &&
				createPortal(
					<CredentialModal
						credentialType={credentialType}
						credentialId={dialog.id}
						onClose={close}
						onSaved={async (id) => {
							await load();
							onChange(String(id));
							close();
						}}
						onDeleted={async (id) => {
							await load();
							if (String(id) === String(value)) onChange('');
							close();
						}}
					/>,
					document.body,
				)}
		</div>
	);
}

// Older saved workflows kept key/value data as a JSON string, so both forms are read.
function toRows(value) {
	if (Array.isArray(value)) return value;
	if (typeof value === 'string' && value.trim()) {
		try {
			const parsed = JSON.parse(value);
			if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
				return Object.entries(parsed).map(([key, entry]) => ({
					key,
					value: typeof entry === 'string' ? entry : JSON.stringify(entry),
				}));
			}
		} catch {
			// Fall through to an empty list.
		}
	}
	return [];
}

function KeyValueEditor({ value, onChange, onBlur }) {
	const rows = toRows(value);
	const update = (index, changes) =>
		onChange(rows.map((row, i) => (i === index ? { ...row, ...changes } : row)));

	return (
		<div className="kv-editor">
			{rows.map((row, index) => (
				<div className="kv-row" key={index}>
					<input
						placeholder="name"
						aria-label={`Name ${index + 1}`}
						spellCheck={false}
						value={row.key}
						onBlur={onBlur}
						onChange={(e) => update(index, { key: e.target.value })}
					/>
					<input
						placeholder="value"
						aria-label={`Value ${index + 1}`}
						spellCheck={false}
						value={row.value}
						onBlur={onBlur}
						onChange={(e) => update(index, { value: e.target.value })}
					/>
					<Button
						variant="ghost"
						size="sm"
						icon={X}
						aria-label={`Remove field ${index + 1}`}
						onClick={() => onChange(rows.filter((_, i) => i !== index))}
					/>
				</div>
			))}
			<Button variant="secondary" size="sm" className="btn-dashed" icon={Plus} onClick={() => onChange(rows.concat({ key: '', value: '' }))}>
				Add field
			</Button>
		</div>
	);
}

function isEmpty(field, value) {
	if (field.type === 'keyvalue') return toRows(value).length === 0;
	return value === undefined || value === null || String(value).trim() === '';
}

function errorFor(definition, field, value) {
	if ((REQUIRED_FIELDS[definition.type] || []).includes(field.name) && isEmpty(field, value)) {
		return field.type === 'workflow' ? 'Select a workflow.' : 'This field is required.';
	}
	if (field.type === 'keyvalue' && toRows(value).some((row) => !String(row.key).trim() && String(row.value).trim())) {
		return 'Each value needs a name.';
	}
	return '';
}

function ParamField({ definition, field, value, error, onChange, onTouch }) {
	const showExpression = (field.type === 'text' || field.type === 'textarea') && !NO_EXPRESSION.includes(field.name);
	const help = (
		<>
			{field.description}
			{showExpression && (
				<span className="expr-hint">
					{field.description ? ' ' : ''}Expression: <code>{'{{ $json.field }}'}</code>
				</span>
			)}
		</>
	);
	const label = REQUIRED_FIELDS[definition.type]?.includes(field.name) ? `${field.label} *` : field.label;

	return (
		<Field label={label} help={field.description || showExpression ? help : undefined} error={error}>
			{field.type === 'select' ? (
				<select value={value} onBlur={onTouch} onChange={(e) => onChange(e.target.value)}>
					{field.options.map((option) => (
						<option key={option}>{option}</option>
					))}
				</select>
			) : field.type === 'textarea' ? (
				<textarea
					className={NO_EXPRESSION.includes(field.name) ? 'mono-input' : undefined}
					rows={field.rows || 6}
					spellCheck={false}
					value={value}
					onBlur={onTouch}
					onChange={(e) => onChange(e.target.value)}
				/>
			) : field.type === 'text' ? (
				<input
					spellCheck={false}
					value={value}
					placeholder={field.placeholder}
					onBlur={onTouch}
					onChange={(e) => onChange(e.target.value)}
				/>
			) : field.type === 'workflow' ? (
				<WorkflowSelect value={value} onChange={onChange} />
			) : field.type === 'credential' ? (
				<CredentialSelect credentialType={field.credentialType} value={value} onChange={onChange} />
			) : field.type === 'keyvalue' ? (
				<KeyValueEditor value={value} onChange={onChange} onBlur={onTouch} />
			) : null}
		</Field>
	);
}

// The fields of one node. It remounts for each node, so the "touched" state starts empty.
function NodeFields({ node, definition, onChange }) {
	const [touched, setTouched] = useState({});
	const [optionsOpen, setOptionsOpen] = useState(false);
	const [errorsOpen, setErrorsOpen] = useState(false);
	const params = { ...definition.params, ...node.data.params };
	const setParam = (name, value) => onChange(node.id, { params: { ...params, [name]: value } });
	const touch = (name) => setTouched((current) => (current[name] ? current : { ...current, [name]: true }));

	const rare = RARE_FIELDS[definition.type] || [];
	const isRare = (field) => field.advanced || rare.includes(field.name);
	const credentialFields = definition.fields.filter((field) => field.type === 'credential');
	const mainFields = definition.fields.filter((field) => field.type !== 'credential' && !isRare(field));
	const optionFields = definition.fields.filter((field) => field.type !== 'credential' && isRare(field));

	const render = (field) => {
		const error = touched[field.name] ? errorFor(definition, field, params[field.name]) : '';
		return (
			<ParamField
				key={field.name}
				definition={definition}
				field={field}
				value={params[field.name]}
				error={error}
				onChange={(value) => setParam(field.name, value)}
				onTouch={() => touch(field.name)}
			/>
		);
	};

	const settings = node.data.settings || {};
	const setSetting = (name, value) => onChange(node.id, { settings: { ...settings, [name]: value } });
	const clampNumber = (value, max) => Math.min(Math.max(Number(value) || 0, 0), max);

	return (
		<>
			<section className="section">
				<h4 className="section-title">Node</h4>
				<Field label="Name" error={node.data.label.trim() ? '' : 'Name is required.'}>
					<input value={node.data.label} onChange={(e) => onChange(node.id, { label: e.target.value })} />
				</Field>
			</section>
			{credentialFields.length > 0 && (
				<section className="section">
					<h4 className="section-title">Credentials</h4>
					{credentialFields.map(render)}
				</section>
			)}
			{mainFields.length > 0 && (
				<section className="section">
					<h4 className="section-title">Parameters</h4>
					{mainFields.map(render)}
				</section>
			)}
			{definition.fields.length === 0 && <p className="hint">This node has no settings.</p>}
			{optionFields.length > 0 && (
				<section className="section">
					<button
						type="button"
						className="section-toggle"
						aria-expanded={optionsOpen}
						onClick={() => setOptionsOpen(!optionsOpen)}
					>
						{optionsOpen ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
						Options
					</button>
					{optionsOpen && optionFields.map(render)}
				</section>
			)}
			{!definition.trigger && (
				<section className="section">
					<button
						type="button"
						className="section-toggle"
						aria-expanded={errorsOpen}
						onClick={() => setErrorsOpen(!errorsOpen)}
					>
						{errorsOpen ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
						Error handling
					</button>
					{errorsOpen && (
						<>
							<Field label="On error">
								<select value={settings.onError || 'stop'} onChange={(e) => setSetting('onError', e.target.value)}>
									<option value="stop">Stop the workflow</option>
									<option value="continue">Continue with the input data</option>
								</select>
							</Field>
							<Field label="Retries on fail (0 to 3)">
								<input
									type="number"
									min="0"
									max="3"
									value={settings.retries ?? 0}
									onChange={(e) => setSetting('retries', clampNumber(e.target.value, 3))}
								/>
							</Field>
							<Field label="Wait between retries (seconds, 0 to 5)">
								<input
									type="number"
									min="0"
									max="5"
									value={settings.retryWait ?? 0}
									onChange={(e) => setSetting('retryWait', clampNumber(e.target.value, 5))}
								/>
							</Field>
							<p className="hint">
								Only this block runs again. Retries can send an email or request more than once, so use them with care.
							</p>
						</>
					)}
				</section>
			)}
		</>
	);
}

// The public URL of a Webhook block. It exists after the workflow is saved, and works when the workflow is active.
function WebhookUrl({ trigger }) {
	const [copied, setCopied] = useState(false);
	if (!trigger?.path) {
		return (
			<section className="section">
				<h4 className="section-title">Webhook URL</h4>
				<p className="hint">Save the workflow to get the URL.</p>
			</section>
		);
	}
	const url = `${window.location.origin}${trigger.path}`;
	const copy = async () => {
		try {
			await navigator.clipboard.writeText(url);
			setCopied(true);
			setTimeout(() => setCopied(false), 1500);
		} catch {
			// The user can still select the text.
		}
	};
	return (
		<section className="section">
			<h4 className="section-title">Webhook URL</h4>
			<div className="url-row">
				<input readOnly spellCheck={false} value={url} onFocus={(e) => e.target.select()} aria-label="Webhook URL" />
				<Button onClick={copy}>{copied ? 'Copied' : 'Copy'}</Button>
			</div>
			<p className="hint">
				Send a {trigger.method} request to this URL. The workflow must be active. The URL is secret: anyone who has it can start the workflow.
			</p>
		</section>
	);
}

export default function NodeSettings({ node, onChange, onDelete, onClose, onRunFrom, pin, onPin, onUnpin, trigger }) {
	const { getNodeType } = useNodeTypes();
	const [pinOpen, setPinOpen] = useState(false);
	const [width, setWidth] = useState(340);
	const [collapsed, setCollapsed] = useState(false);
	const [dragging, setDragging] = useState(false);
	const drag = useRef(null);

	const clamp = (value) => Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, value));
	const onPointerDown = (event) => {
		drag.current = { x: event.clientX, width };
		event.currentTarget.setPointerCapture(event.pointerId);
		setDragging(true);
	};
	const onPointerMove = (event) => {
		if (drag.current) setWidth(clamp(drag.current.width + (drag.current.x - event.clientX)));
	};
	const onPointerUp = () => {
		drag.current = null;
		setDragging(false);
	};
	const onResizeKey = (event) => {
		if (event.key === 'ArrowLeft') setWidth((current) => clamp(current + 20));
		if (event.key === 'ArrowRight') setWidth((current) => clamp(current - 20));
	};

	if (collapsed) {
		return (
			<aside className="node-settings collapsed" aria-label="Node settings">
				<Button variant="ghost" icon={PanelRightOpen} aria-label="Expand settings panel" onClick={() => setCollapsed(false)} />
			</aside>
		);
	}

	const definition = node ? getNodeType(node.data.nodeType) : null;
	const Icon = iconOf(definition);

	const collapseButton = (
		<Button variant="ghost" icon={PanelRightClose} aria-label="Collapse settings panel" onClick={() => setCollapsed(true)} />
	);

	return (
		<aside className="node-settings" style={{ width }} aria-label="Node settings">
			<div
				className={`resizer${dragging ? ' dragging' : ''}`}
				role="separator"
				aria-orientation="vertical"
				aria-label="Resize settings panel"
				aria-valuemin={MIN_WIDTH}
				aria-valuemax={MAX_WIDTH}
				aria-valuenow={width}
				tabIndex={0}
				onPointerDown={onPointerDown}
				onPointerMove={onPointerMove}
				onPointerUp={onPointerUp}
				onKeyDown={onResizeKey}
			/>
			<div className="ns-head">
				{definition && (
					<span className="icon-tile" style={{ '--c': definition.color }}>
						<Icon size={18} aria-hidden="true" />
					</span>
				)}
				<div className="ns-head-text">
					<div className="ns-title">{node ? node.data.label || 'Untitled' : 'Settings'}</div>
					{node && <div className="ns-type">{definition ? `${definition.label} · ${definition.type}` : node.data.nodeType}</div>}
				</div>
				{collapseButton}
			</div>
			<div className="ns-body">
				{!node && <p className="hint">Select a node to edit its settings.</p>}
				{node && !definition && <p className="error">Unknown node type "{node.data.nodeType}".</p>}
				{node && definition && <NodeFields key={node.id} node={node} definition={definition} onChange={onChange} />}
				{node && definition?.type === 'webhook' && <WebhookUrl trigger={trigger} />}
				{node && definition && pin !== undefined && (
					<div className="pin-box">
						<div className="pin-box-title">
							<Pin size={14} aria-hidden="true" /> Pinned data
						</div>
						<p className="hint">
							{pin ? 'This block does not run. It returns the pinned data.' : 'Pin sample or saved output so this block does not run in test runs.'}
						</p>
						<div className="pin-box-actions">
							<Button size="sm" onClick={() => setPinOpen(true)}>
								{pin ? 'Edit' : 'Add data'}
							</Button>
							{pin && (
								<Button size="sm" icon={PinOff} onClick={() => onUnpin?.(node.id)}>
									Unpin
								</Button>
							)}
						</div>
					</div>
				)}
				{pinOpen && (
					<PinDataModal
						ports={definition?.outputs?.length ? definition.outputs : ['main']}
						pin={pin}
						onClose={() => setPinOpen(false)}
						onSave={(outputs) => {
							setPinOpen(false);
							onPin?.(node.id, outputs);
						}}
					/>
				)}
			</div>
			{node && (
				<div className="ns-foot">
					<Button variant="danger" size="sm" icon={Trash2} onClick={() => onDelete?.(node.id)}>
						Delete node
					</Button>
					<span className="spacer" />
					{onRunFrom && (
						<Button size="sm" icon={Play} onClick={onRunFrom} title="Use the stored output of the blocks before this block">
							Run from here
						</Button>
					)}
					<Button size="sm" onClick={() => onClose?.()}>
						Done
					</Button>
				</div>
			)}
		</aside>
	);
}
