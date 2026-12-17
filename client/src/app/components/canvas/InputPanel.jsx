import { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
// Field tree of one source block. The Dynamic picker uses it.
import { expressionFor, isObject } from '../../lib/inputs.js';

const MAX_ARRAY_ROWS = 5;

const typeOf = (value) => (value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value);

function preview(value) {
	if (Array.isArray(value)) return `${value.length} item${value.length === 1 ? '' : 's'}`;
	if (isObject(value)) return `${Object.keys(value).length} field${Object.keys(value).length === 1 ? '' : 's'}`;
	const text = typeof value === 'string' ? value : JSON.stringify(value);
	return text.length > 40 ? `${text.slice(0, 40)}…` : text;
}

function FieldRow({ name, value, path, base, depth, onInsert }) {
	const [open, setOpen] = useState(false);
	const expression = expressionFor(base, path);
	const children = isObject(value)
		? Array.isArray(value)
			? value.slice(0, MAX_ARRAY_ROWS).map((child, index) => [index, child])
			: Object.entries(value)
		: [];
	const type = typeOf(value);

	return (
		<li>
			<div className="input-row" style={{ paddingLeft: `calc(${depth} * var(--sp-3))` }}>
				{children.length > 0 ? (
					<button
						type="button"
						className="input-row-toggle"
						aria-expanded={open}
						aria-label={`${open ? 'Collapse' : 'Expand'} ${name}`}
						onClick={() => setOpen(!open)}
					>
						{open ? <ChevronDown size={12} aria-hidden="true" /> : <ChevronRight size={12} aria-hidden="true" />}
					</button>
				) : (
					<span className="input-row-toggle" aria-hidden="true" />
				)}
				<button
					type="button"
					className="input-pill"
					draggable
					title={`Click to insert, or drag into a field.\n${expression}`}
					onDragStart={(event) => {
						event.dataTransfer.setData('text/plain', expression);
						event.dataTransfer.effectAllowed = 'copy';
					}}
					onClick={() => onInsert(expression)}
				>
					<span className="input-pill-name">{name}</span>
					<span className={`input-pill-type type-${type}`}>{type}</span>
				</button>
				<span className="input-row-value" title={typeof value === 'string' ? value : undefined}>
					{preview(value)}
				</span>
			</div>
			{open && children.length > 0 && (
				<ul>
					{children.map(([key, child]) => (
						<FieldRow key={key} name={String(key)} value={child} path={[...path, key]} base={base} depth={depth + 1} onInsert={onInsert} />
					))}
				</ul>
			)}
		</li>
	);
}

// The field tree of one source block. It uses the first item.
export function SourceFields({ source, onInsert }) {
	const first = source.items[0]?.json;
	const fields = isObject(first) ? Object.entries(first) : [];
	if (first === undefined) {
		return <p className="hint">{source.name} has no data yet. Run the workflow or pin data on that block to see its fields.</p>;
	}
	return (
		<>
			{!isObject(first) ? (
				<ul className="input-tree">
					<FieldRow name="value" value={first} path={[]} base={source.base} depth={0} onInsert={onInsert} />
				</ul>
			) : fields.length === 0 ? (
				<p className="hint">The first item of {source.name} has no fields.</p>
			) : (
				<ul className="input-tree">
					{fields.map(([key, value]) => (
						<FieldRow key={key} name={key} value={value} path={[key]} base={source.base} depth={0} onInsert={onInsert} />
					))}
				</ul>
			)}
			{source.items.length > 1 && <p className="hint">{source.items.length} items. Fields are from the first item.</p>}
		</>
	);
}
