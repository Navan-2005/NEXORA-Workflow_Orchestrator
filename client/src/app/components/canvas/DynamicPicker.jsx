import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, X } from 'lucide-react';
import { describeReference, expressionFor, flattenFields, isObject } from '../../lib/inputs.js';
import { SourceFields } from './InputPanel.jsx';

const pathText = (path) => path.map((key) => (typeof key === 'number' ? `[${key}]` : key)).join('.').replace(/\.\[/g, '[');

// The Dynamic mode of a field. The user picks one field of a block before this block, and the field holds its reference.
export default function DynamicPicker({ value, sources, onPick, onClear }) {
	const [open, setOpen] = useState(false);
	const [query, setQuery] = useState('');
	const ref = useRef(null);

	useEffect(() => {
		if (!open) return undefined;
		const onDown = (event) => {
			if (ref.current && !ref.current.contains(event.target)) setOpen(false);
		};
		const onKey = (event) => event.key === 'Escape' && setOpen(false);
		window.addEventListener('pointerdown', onDown, true);
		window.addEventListener('keydown', onKey);
		return () => {
			window.removeEventListener('pointerdown', onDown, true);
			window.removeEventListener('keydown', onKey);
		};
	}, [open]);

	const pick = (expression) => {
		onPick(expression);
		setOpen(false);
		setQuery('');
	};

	const text = query.trim().toLowerCase();
	const matches = useMemo(() => {
		if (!text) return [];
		return sources.flatMap((source) => {
			const first = source.items[0]?.json;
			const fields = isObject(first) ? flattenFields(first) : first === undefined ? [] : [{ path: [], value: first }];
			return fields
				.filter((field) => pathText(field.path).toLowerCase().includes(text))
				.map((field) => ({ source, path: field.path }));
		});
	}, [sources, text]);

	return (
		<div className="dynamic-picker" ref={ref}>
			<div className="dynamic-value">
				<button type="button" className="dynamic-button" aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen(!open)}>
					<span className={value ? 'dynamic-text' : 'dynamic-text placeholder'}>
						{value ? describeReference(value, sources) : 'Select a field from a previous block'}
					</span>
					<ChevronDown size={14} aria-hidden="true" />
				</button>
				{value && (
					<button type="button" className="dynamic-clear" aria-label="Clear the selected field" onClick={onClear}>
						<X size={14} aria-hidden="true" />
					</button>
				)}
			</div>
			{open && (
				<div className="dynamic-menu" role="dialog" aria-label="Fields of the previous blocks">
					{sources.length === 0 ? (
						<p className="hint">Connect a block to this block to use its data.</p>
					) : (
						<>
							<input
								autoFocus
								type="search"
								placeholder="Search fields"
								aria-label="Search fields"
								value={query}
								onChange={(event) => setQuery(event.target.value)}
							/>
							<div className="dynamic-list">
								{text ? (
									matches.length === 0 ? (
										<p className="hint">No fields found.</p>
									) : (
										matches.map(({ source, path }) => (
											<button
												key={`${source.id}:${pathText(path)}`}
												type="button"
												className="dynamic-match"
												onClick={() => pick(expressionFor(source.base, path))}
											>
												<span className="dynamic-match-block">{source.name}</span>
												<span>{pathText(path) || 'value'}</span>
											</button>
										))
									)
								) : (
									sources.map((source) => (
										<section key={source.id} className="dynamic-source" aria-label={source.name}>
											<h5>{source.direct ? `${source.name} (previous block)` : source.name}</h5>
											<SourceFields source={source} onInsert={pick} />
										</section>
									))
								)}
							</div>
						</>
					)}
				</div>
			)}
		</div>
	);
}
