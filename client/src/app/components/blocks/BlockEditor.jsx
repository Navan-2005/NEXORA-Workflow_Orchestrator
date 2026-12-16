import { useState } from 'react';
import { ArrowLeft, Plus, RotateCcw, Save, X } from 'lucide-react';
import FunctionBlockForm, { FUNCTION_TEMPLATE } from './FunctionBlockForm.jsx';
import CodeEditor from './CodeEditor.jsx';
import Button from '../ui/Button.jsx';
import Field from '../ui/Field.jsx';
import Toggle from '../ui/Toggle.jsx';
import { useFeedback } from '../ui/Feedback.jsx';

const FIELD_TYPES = ['text', 'textarea', 'select', 'keyvalue', 'workflow'];
const DEFAULT_CODE = '// `items` is the list of incoming items, `params` holds the block settings.\nreturn items;';

const emptyBlock = {
	type: '',
	label: '',
	color: '#6b7280',
	trigger: false,
	kind: 'function',
	returns: 'data',
	outputs: ['main'],
	fields: [],
	params: {},
	code: FUNCTION_TEMPLATE,
	builtin: false,
};

export default function BlockEditor({ block, blocks = [], isNew, onSave, onCancel, onReset }) {
	const [form, setForm] = useState(block ? structuredClone(block) : structuredClone(emptyBlock));
	const [error, setError] = useState('');
	const [saving, setSaving] = useState(false);
	const [source, setSource] = useState('');
	const feedback = useFeedback();
	const isFunction = form.kind === 'function';

	const set = (patch) => setForm((current) => ({ ...current, ...patch }));

	// A built-in block gives its function version (template). A block of the user gives its own code.
	const copyable = (item) => (item.builtin ? !!item.template : !!item.code);
	const copyFrom = (type) => {
		setSource(type);
		const item = blocks.find((entry) => entry.type === type);
		if (!item) return setForm((current) => ({ ...structuredClone(emptyBlock), type: current.type }));
		const base = item.builtin ? item.template : item;
		setForm((current) => ({
			...structuredClone(emptyBlock),
			type: current.type,
			label: `${item.label} copy`,
			color: item.color,
			kind: item.builtin ? 'function' : item.kind,
			returns: base.returns ?? 'data',
			outputs: structuredClone(base.outputs),
			params: structuredClone(base.params ?? {}),
			fields: item.builtin ? [] : structuredClone(item.fields ?? []),
			trigger: item.builtin ? false : !!item.trigger,
			code: base.code,
		}));
	};
	const setKind = (kind) =>
		set(
			kind === 'function'
				? { kind, returns: 'data', outputs: ['main'], code: FUNCTION_TEMPLATE, trigger: false }
				: { kind, returns: 'data', outputs: ['main'], code: DEFAULT_CODE },
		);
	const setField = (index, patch) =>
		set({ fields: form.fields.map((field, i) => (i === index ? { ...field, ...patch } : field)) });
	const setDefault = (name, value) => set({ params: { ...form.params, [name]: value } });

	const addField = () =>
		set({ fields: [...form.fields, { name: '', label: '', type: 'text' }] });
	const removeField = (index) => set({ fields: form.fields.filter((_, i) => i !== index) });

	const submit = async (event) => {
		event.preventDefault();
		setError('');
		setSaving(true);
		try {
			await onSave(form, isNew);
		} catch (err) {
			setError(err.message);
			setSaving(false);
		}
	};

	const reset = async () => {
		const ok = await feedback.confirm({
			title: 'Reset block?',
			message: 'Put the code and settings back to the original version?',
			confirmLabel: 'Reset',
		});
		if (!ok) return;
		try {
			await onReset(form);
		} catch (err) {
			setError(err.message);
		}
	};

	return (
		<form className="block-editor" onSubmit={submit}>
			<div className="be-head">
				<Button variant="ghost" icon={ArrowLeft} aria-label="Back to blocks" onClick={onCancel} />
				<h2>{isNew ? 'New block' : `Edit block: ${block.label}`}</h2>
				{!isNew && onReset && (
					<Button icon={RotateCcw} onClick={reset}>
						Reset to original
					</Button>
				)}
				<Button onClick={onCancel}>Cancel</Button>
				<Button type="submit" variant="primary" icon={Save} loading={saving}>
					Save
				</Button>
			</div>

			{error && (
				<p className="banner banner-error" role="alert">
					{error}
				</p>
			)}

			{isNew && (
				<div className="be-top">
					<Field label="Start from an existing block" help="Copies the code, settings and outputs. The copy is a separate block.">
						<select value={source} onChange={(e) => copyFrom(e.target.value)}>
							<option value="">Empty block</option>
							{blocks.map((item) => (
								<option key={item.type} value={item.type} disabled={!copyable(item)}>
									{item.label}
									{item.builtin ? ' (built-in)' : ''}
									{copyable(item) ? '' : ' - cannot be copied'}
								</option>
							))}
						</select>
					</Field>
					<Field label="Block kind">
						<select value={form.kind} onChange={(e) => setKind(e.target.value)}>
							<option value="function">Function (recommended): write one function</option>
							<option value="code">Advanced: code that works on items and params</option>
						</select>
					</Field>
				</div>
			)}

			{isFunction && <FunctionBlockForm form={form} set={set} part="test" />}

			<div className="be-cols">
				<div className="be-side">
					<section className="card be-panel">
						<h3>Block</h3>
						<Field label="Name">
							<input value={form.label} onChange={(e) => set({ label: e.target.value })} required maxLength={60} />
						</Field>
						<Field label="Type id" help={isNew ? 'Lowercase letters, digits and _ (2-40 chars). Cannot be changed later.' : 'Cannot be changed after the block is created.'}>
							<input
								value={form.type}
								onChange={(e) => set({ type: e.target.value })}
								disabled={!isNew}
								pattern="[a-z][a-z0-9_]{1,39}"
								title="Lowercase letters, digits and _ (2-40 chars)"
								required
							/>
						</Field>
						<Field label="Colour">
							<input type="color" value={form.color} onChange={(e) => set({ color: e.target.value })} />
						</Field>
						<div className="field">
							<span className="field-label">Preview</span>
							<div className="block-preview" style={{ borderColor: form.color }}>
								{form.label || 'Block'}
							</div>
						</div>
					</section>

					<section className="card be-panel">
						{isFunction ? (
							<FunctionBlockForm form={form} set={set} part="settings" />
						) : (
							<>
								<Toggle
									checked={form.trigger}
									onChange={(trigger) => set({ trigger })}
									label="Trigger block (starts a workflow, no input)"
								/>
								<Field
									label="Outputs (comma separated)"
									help={<>Code can return an object like {'{ true: [...], false: [...] }'} to use several outputs.</>}
								>
									<input
										value={form.outputs.join(', ')}
										onChange={(e) =>
											set({ outputs: e.target.value.split(',').map((name) => name.trim()).filter(Boolean) })
										}
									/>
								</Field>
								<h3>Settings shown on the block</h3>
								{form.fields.length === 0 && <p className="muted">No settings.</p>}
								{form.fields.map((field, index) => (
									<div key={index} className="field-def">
										<input
											placeholder="name"
											aria-label="Setting name"
											value={field.name}
											onChange={(e) => setField(index, { name: e.target.value })}
										/>
										<input
											placeholder="Label"
											aria-label="Setting label"
											value={field.label}
											onChange={(e) => setField(index, { label: e.target.value })}
										/>
										<select
											aria-label="Setting type"
											value={field.type}
											onChange={(e) => setField(index, { type: e.target.value })}
										>
											{FIELD_TYPES.map((type) => (
												<option key={type}>{type}</option>
											))}
										</select>
										{field.type !== 'keyvalue' ? (
											<input
												placeholder="default value"
												aria-label="Default value"
												value={form.params[field.name] ?? ''}
												onChange={(e) => setDefault(field.name, e.target.value)}
											/>
										) : (
											<span />
										)}
										{field.type === 'select' && (
											<input
												className="wide"
												placeholder="options, comma separated"
												aria-label="Options"
												value={(field.options || []).join(', ')}
												onChange={(e) =>
													setField(index, { options: e.target.value.split(',').map((o) => o.trim()).filter(Boolean) })
												}
											/>
										)}
										<input
											className="wide"
											placeholder="help text"
											aria-label="Help text"
											value={field.description || ''}
											onChange={(e) => setField(index, { description: e.target.value })}
										/>
										<Button
											variant="ghost"
											size="sm"
											className="danger-text"
											icon={X}
											aria-label={`Remove setting ${index + 1}`}
											onClick={() => removeField(index)}
										/>
									</div>
								))}
								<Button variant="secondary" size="sm" className="btn-dashed" icon={Plus} onClick={addField}>
									Add setting
								</Button>
							</>
						)}
					</section>
				</div>

				<div className="be-code">
					{isFunction ? (
						<FunctionBlockForm form={form} set={set} part="code" />
					) : (
						<Field label="Code (JavaScript)" help="Runs on the server with a 1 second limit. Return a list of items.">
							<CodeEditor label="Code (JavaScript)" value={form.code} onChange={(code) => set({ code })} />
						</Field>
					)}
				</div>
			</div>
		</form>
	);
}
