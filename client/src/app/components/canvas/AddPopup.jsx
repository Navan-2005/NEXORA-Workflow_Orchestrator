import { useEffect, useMemo, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { useNodeTypes } from '../../stores/NodeTypesContext.jsx';
import { CATEGORIES, categoryOf, iconOf } from '../../lib/nodeMeta.js';

const WIDTH = 260;
const HEIGHT = 360;

// A small search list that opens next to the add button. It only lists blocks that can take an input.
export default function AddPopup({ x, y, onPick, onClose }) {
	const { nodeTypes } = useNodeTypes();
	const [query, setQuery] = useState('');
	const ref = useRef(null);

	useEffect(() => {
		const onKey = (event) => event.key === 'Escape' && onClose();
		const onDown = (event) => {
			if (ref.current && !ref.current.contains(event.target)) onClose();
		};
		window.addEventListener('keydown', onKey);
		window.addEventListener('pointerdown', onDown, true);
		return () => {
			window.removeEventListener('keydown', onKey);
			window.removeEventListener('pointerdown', onDown, true);
		};
	}, [onClose]);

	const groups = useMemo(() => {
		const text = query.trim().toLowerCase();
		const found = nodeTypes.filter(
			(item) => (item.inputs ?? 1) > 0 && (!text || `${item.label} ${item.type}`.toLowerCase().includes(text)),
		);
		return CATEGORIES.map((category) => ({
			category,
			items: found.filter((item) => categoryOf(item) === category),
		})).filter((group) => group.items.length > 0);
	}, [nodeTypes, query]);

	const left = Math.max(8, Math.min(x, window.innerWidth - WIDTH - 8));
	const top = Math.max(8, Math.min(y, window.innerHeight - HEIGHT - 8));

	return (
		<div ref={ref} className="add-popup" style={{ left, top }} role="dialog" aria-label="Add a block">
			<div className="search">
				<Search size={14} aria-hidden="true" />
				<input
					autoFocus
					type="search"
					placeholder="Search blocks"
					aria-label="Search blocks"
					value={query}
					onChange={(event) => setQuery(event.target.value)}
					onKeyDown={(event) => {
						if (event.key === 'Enter' && groups[0]) onPick(groups[0].items[0]);
					}}
				/>
			</div>
			<div className="node-panel-list">
				{groups.length === 0 && <p className="hint">No blocks found.</p>}
				{groups.map(({ category, items }) => (
					<section key={category} className="palette-group" aria-label={category}>
						<h4>{category}</h4>
						{items.map((item) => {
							const Icon = iconOf(item);
							return (
								<button key={item.type} type="button" className="palette-item" onClick={() => onPick(item)}>
									<span className="icon-tile icon-tile-sm" style={{ '--c': item.color }}>
										<Icon size={14} aria-hidden="true" />
									</span>
									<span>{item.label}</span>
								</button>
							);
						})}
					</section>
				))}
			</div>
		</div>
	);
}
