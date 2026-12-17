import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useParams } from 'react-router-dom';
import { ChevronDown, ChevronRight, PanelRightClose, PanelRightOpen, Pin, PinOff, Play, Plus, Trash2, X } from 'lucide-react';
import PinDataModal from './PinDataModal.jsx';
import DynamicPicker from './DynamicPicker.jsx';
import { isFieldReference } from '../../lib/inputs.js';
import { listCredentials, listCredentialTypes } from '../../api/credentials.js';
import CredentialModal from '../credentials/CredentialModal.jsx';
import { getWebhookTest, getWorkflows, listenWebhookTest, stopWebhookTest } from '../../api/workflows.js';
import { useNodeTypes } from '../../stores/NodeTypesContext.jsx';
import { iconOf } from '../../lib/nodeMeta.js';
import { MAX_SWITCH_RULES, portsOf, rulesOf } from '../../lib/ports.js';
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
	wait: ['amount'],
	email: ['to'],
	emailjs: ['serviceId', 'templateId'],
	subworkflow: ['workflowId'],
	variable: ['name'],
	setvariable: ['variable'],
};

// The types that each Set Variable operation works with. The server checks the same rules.
const OPERATIONS_BY_TYPE = {
	set: ['string', 'number', 'boolean', 'object', 'array', 'any'],
	add: ['number'],
	subtract: ['number'],
	append: ['string'],
	push: ['array'],
};

// Code fields do not read expressions.
const NO_EXPRESSION = ['code', 'sampleData', 'path'];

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

// Lists the credentials of the user for one or more types. The block stores only the credential id.
// Credentials are created and edited here, or on the Credentials page.
const NEW_CREDENTIAL = '__new__:';

function CredentialSelect({ credentialType, credentialTypes, value, onChange }) {
	const accepted = credentialTypes || [credentialType];
	const acceptedKey = accepted.join(',');
	const [credentials, setCredentials] = useState([]);
	const [labels, setLabels] = useState({});
	const [dialog, setDialog] = useState(null);

	const load = () =>
		listCredentials()
			.then((list) => setCredentials(list.filter((item) => accepted.includes(item.type))))
			.catch(() => setCredentials([]));

	useEffect(() => {
		load();
		listCredentialTypes()
			.then((list) => setLabels(Object.fromEntries(list.map((item) => [item.type, item.label]))))
			.catch(() => setLabels({}));
	}, [acceptedKey]);

	const close = () => setDialog(null);
	const current = credentials.find((item) => String(item.id) === String(value));
	const handleChange = (next) =>
		next.startsWith(NEW_CREDENTIAL) ? setDialog({ id: null, type: next.slice(NEW_CREDENTIAL.length) }) : onChange(next);

	return (
		<div className="credential-picker">
			<select value={current ? String(value) : ''} onChange={(e) => handleChange(e.target.value)}>
				<option value="">{accepted.includes('smtp') ? 'None (use the server settings)' : 'None'}</option>
				{credentials.map((item) => (
					<option key={item.id} value={String(item.id)}>
						{accepted.length > 1 ? `${item.name} (${labels[item.type] || item.type})` : item.name}
					</option>
				))}
				{accepted.map((type) => (
					<option key={type} value={NEW_CREDENTIAL + type}>
						{accepted.length > 1 ? `+ New ${labels[type] || type} credential` : '+ Create new credential'}
					</option>
				))}
			</select>
			{current && (
				<Button size="sm" onClick={() => setDialog({ id: value, type: current.type })}>
					Edit credential
				</Button>
			)}
			{dialog &&
				createPortal(
					<CredentialModal
						credentialType={dialog.type}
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
						data-expr="true"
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

const OPERATORS = ['equals', 'notEquals', 'contains', 'greaterThan', 'lessThan', 'isEmpty', 'exists'];

// Rules of a Switch block. Each rule has a stable id, so its connection stays when other rules change.
function RulesEditor({ value, onChange }) {
	const rules = rulesOf({ rules: value });
	const update = (index, changes) => onChange(rules.map((rule, i) => (i === index ? { ...rule, ...changes } : rule)));
	const nextId = () => `r${Math.max(0, ...rules.map((rule) => Number(String(rule.id).slice(1)) || 0)) + 1}`;

	return (
		<div className="rules-editor">
			{rules.map((rule, index) => (
				<div className="rule-card" key={rule.id}>
					<div className="rule-head">
						<input
							placeholder={`Rule ${index + 1}`}
							aria-label={`Name of rule ${index + 1}`}
							value={rule.name}
							onChange={(e) => update(index, { name: e.target.value })}
						/>
						<Button
							variant="ghost"
							size="sm"
							icon={X}
							aria-label={`Remove rule ${index + 1}`}
							disabled={rules.length <= 1}
							onClick={() => onChange(rules.filter((_, i) => i !== index))}
						/>
					</div>
					<div className="rule-body">
						<select
							aria-label={`Operator of rule ${index + 1}`}
							value={rule.operator}
							onChange={(e) => update(index, { operator: e.target.value })}
						>
							{OPERATORS.map((operator) => (
								<option key={operator}>{operator}</option>
							))}
						</select>
						<input
							placeholder="Compare with, for example refund"
							aria-label={`Value of rule ${index + 1}`}
							spellCheck={false}
							value={rule.value}
							onChange={(e) => update(index, { value: e.target.value })}
						/>
					</div>
				</div>
			))}
			<Button
				variant="secondary"
				size="sm"
				className="btn-dashed"
				icon={Plus}
				disabled={rules.length >= MAX_SWITCH_RULES}
				onClick={() => onChange(rules.concat({ id: nextId(), name: '', operator: 'equals', value: '' }))}
			>
				Add rule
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

function ParamField({ definition, field, value, error, onChange, onTouch, inputSources, variables = [], selectedVariable }) {
	const showExpression = (field.type === 'text' || field.type === 'textarea') && !NO_EXPRESSION.includes(field.name);
	// Mode: Fixed text, Dynamic (one picked field) or Expression (JavaScript in {{ }}). The saved value is the same text in all modes.
	const [picked, setPicked] = useState(null);
	const text = String(value ?? '');
	const hasExpression = /\{\{/.test(text);
	const reference = isFieldReference(text);
	let mode = 'fixed';
	if (showExpression) {
		if (hasExpression && !reference) mode = 'expression';
		else if (reference) mode = picked === 'expression' ? 'expression' : 'dynamic';
		else mode = picked ?? 'fixed';
	}
	const expression = mode === 'expression';
	const help = field.description;
	const label = REQUIRED_FIELDS[definition.type]?.includes(field.name) ? `${field.label} *` : field.label;
	const inputClass = expression ? 'mono-input expr-input' : NO_EXPRESSION.includes(field.name) ? 'mono-input' : undefined;
	const placeholder = expression && !value ? '{{ $json.field }}' : field.placeholder;
	// Switching away from a picked field or a plain text clears the value, so no hidden text stays behind.
	const choose = (next) => {
		if (next === mode) return;
		if (next === 'fixed' && mode === 'dynamic') onChange('');
		if (next === 'dynamic' && mode === 'fixed' && text) onChange('');
		setPicked(next);
	};
	const toggle = showExpression && (
		<span className="expr-toggle" role="group" aria-label={`${field.label} mode`}>
			<button type="button" aria-pressed={mode === 'fixed'} disabled={mode === 'expression' && hasExpression} title={mode === 'expression' && hasExpression ? 'Remove the {{ }} parts to make this value fixed' : undefined} onClick={() => choose('fixed')}>
				Fixed
			</button>
			<button type="button" aria-pressed={mode === 'dynamic'} disabled={mode === 'expression' && hasExpression && !reference} title={mode === 'expression' && hasExpression && !reference ? 'This value has an expression. Remove it to pick a field.' : undefined} onClick={() => choose('dynamic')}>
				Dynamic
			</button>
			<button type="button" aria-pressed={mode === 'expression'} onClick={() => choose('expression')}>
				Expression
			</button>
		</span>
	);

	return (
		<Field label={label} help={help || undefined} error={error} action={toggle || undefined}>
			{mode === 'dynamic' ? (
				<DynamicPicker value={text} sources={inputSources} onPick={onChange} onClear={() => onChange('')} />
			) : field.type === 'variable' ? (
				<select value={value || ''} onBlur={onTouch} onChange={(e) => onChange(e.target.value)}>
					<option value="">Select a variable…</option>
					{value && !variables.some((item) => item.id === value) && <option value={value}>Missing variable</option>}
					{variables.map((item) => (
						<option key={item.id} value={item.id}>
							{item.name} ({item.type})
						</option>
					))}
				</select>
			) : field.type === 'select' ? (
				<select value={value} onBlur={onTouch} onChange={(e) => onChange(e.target.value)}>
					{(field.name === 'operation' && definition.type === 'setvariable' && selectedVariable
						? field.options.filter((option) => OPERATIONS_BY_TYPE[option].includes(selectedVariable.type))
						: field.options
					).map((option) => (
						<option key={option}>{option}</option>
					))}
				</select>
			) : field.type === 'textarea' ? (
				<textarea
					className={inputClass}
					data-expr={showExpression ? 'true' : undefined}
					rows={field.rows || 6}
					spellCheck={false}
					value={value}
					onBlur={onTouch}
					onChange={(e) => onChange(e.target.value)}
				/>
			) : field.type === 'text' ? (
				<input
					className={inputClass}
					data-expr={showExpression ? 'true' : undefined}
					spellCheck={false}
					value={value}
					placeholder={placeholder}
					onBlur={onTouch}
					onChange={(e) => onChange(e.target.value)}
				/>
			) : field.type === 'workflow' ? (
				<WorkflowSelect value={value} onChange={onChange} />
			) : field.type === 'credential' ? (
				<CredentialSelect credentialType={field.credentialType} credentialTypes={field.credentialTypes} value={value} onChange={onChange} />
			) : field.type === 'keyvalue' ? (
				<KeyValueEditor value={value} onChange={onChange} onBlur={onTouch} />
			) : field.type === 'rules' ? (
				<RulesEditor value={value} onChange={onChange} />
			) : null}
		</Field>
	);
}

// The fields of one node. It remounts for each node, so the "touched" state starts empty.
function NodeFields({ node, definition, onChange, inputSources, variables = [] }) {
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
				inputSources={inputSources}
				variables={variables}
				selectedVariable={variables.find((item) => item.id === params.variable)}
				onChange={(value) => {
					if (field.type !== 'variable') return setParam(field.name, value);
					// A new variable may not support the chosen operation, so the operation goes back to set.
					const type = variables.find((item) => item.id === value)?.type;
					const allowed = !type || OPERATIONS_BY_TYPE[params.operation]?.includes(type);
					onChange(node.id, { params: { ...params, variable: value, ...(allowed ? {} : { operation: 'set' }) } });
				}}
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
function WebhookUrl({ node, trigger, tools, onChange }) {
	const [copied, setCopied] = useState(false);
	const [listening, setListening] = useState(false);
	const [message, setMessage] = useState('');
	const timer = useRef(null);
	const nodeId = node.id;

	const stopPolling = () => {
		clearInterval(timer.current);
		timer.current = null;
	};
	useEffect(() => stopPolling, []);

	if (!trigger?.path) {
		return (
			<section className="section">
				<h4 className="section-title">Webhook URL</h4>
				<p className="hint">Save the workflow to get the URL.</p>
			</section>
		);
	}
	const url = `${window.location.origin}${trigger.path}`;
	const testUrl = `${window.location.origin}${trigger.testPath}`;
	const copy = async (text) => {
		try {
			await navigator.clipboard.writeText(text);
			setCopied(text);
			setTimeout(() => setCopied(false), 1500);
		} catch {
			// The user can still select the text.
		}
	};

	const regenerate = () => {
		const params = node.data.params || {};
		onChange(nodeId, { params: { ...params, urlVersion: (Number(params.urlVersion) || 0) + 1 } });
		setMessage('A new URL is made when you save. The old URL stops working.');
	};

	const stop = async () => {
		stopPolling();
		setListening(false);
		await stopWebhookTest(tools.workflowId, nodeId).catch(() => {});
	};

	const listen = async () => {
		setMessage('');
		try {
			await tools.saveFirst();
			const started = await listenWebhookTest(tools.workflowId, nodeId);
			setListening(true);
			setMessage(`Waiting for a ${started.method} request to the test URL (2 minutes).`);
			stopPolling();
			timer.current = setInterval(async () => {
				try {
					const status = await getWebhookTest(tools.workflowId, nodeId);
					if (status.status === 'waiting') return;
					stopPolling();
					setListening(false);
					if (status.status === 'received') {
						const params = node.data.params || {};
						onChange(nodeId, { params: { ...params, sampleData: JSON.stringify(status.request, null, 2) } });
						setMessage('Request received. It is now the test data of this block. Save to keep it.');
					} else {
						setMessage('Stopped waiting. Click "Listen for test event" to try again.');
					}
				} catch (err) {
					stopPolling();
					setListening(false);
					setMessage(err.message);
				}
			}, 1500);
		} catch (err) {
			setMessage(err.message);
		}
	};

	return (
		<section className="section">
			<h4 className="section-title">Webhook URL</h4>
			<div className="url-row">
				<input readOnly spellCheck={false} value={url} onFocus={(e) => e.target.select()} aria-label="Webhook URL" />
				<Button onClick={() => copy(url)}>{copied === url ? 'Copied' : 'Copy'}</Button>
			</div>
			<p className="hint">
				Send a {trigger.method} request to this URL. The workflow must be active.{' '}
				{trigger.customPath ? 'This URL uses a custom path.' : 'The URL is secret: anyone who has it can start the workflow.'}
			</p>
			{trigger.pathError && <p className="error">{trigger.pathError}</p>}
			<div className="pin-box-actions">
				<Button size="sm" onClick={regenerate} disabled={!!trigger.customPath} title={trigger.customPath ? 'Remove the custom path to use a secret URL' : undefined}>
					Regenerate URL
				</Button>
			</div>

			<h4 className="section-title">Test URL</h4>
			<div className="url-row">
				<input readOnly spellCheck={false} value={testUrl} onFocus={(e) => e.target.select()} aria-label="Test webhook URL" />
				<Button onClick={() => copy(testUrl)}>{copied === testUrl ? 'Copied' : 'Copy'}</Button>
			</div>
			<p className="hint">The test URL works only while the editor listens. It does not start the workflow.</p>
			<div className="pin-box-actions">
				{listening ? (
					<Button size="sm" onClick={stop}>
						Stop listening
					</Button>
				) : (
					<Button size="sm" onClick={listen}>
						Listen for test event
					</Button>
				)}
			</div>
			{message && <p className="hint" role="status">{message}</p>}
		</section>
	);
}

export default function NodeSettings({ node, onChange, onDelete, onClose, onRunFrom, pin, onPin, onUnpin, trigger, webhookTools, inputSources = [], variables = [] }) {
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
				{node && definition && <NodeFields key={node.id} node={node} definition={definition} onChange={onChange} inputSources={inputSources} variables={variables} />}
				{node && definition?.type === 'webhook' && <WebhookUrl key={node.id} node={node} trigger={trigger} tools={webhookTools} onChange={onChange} />}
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
						ports={portsOf(definition, { ...definition?.params, ...node?.data?.params })}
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
