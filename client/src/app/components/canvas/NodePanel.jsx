import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { useNodeTypes } from '../../stores/NodeTypesContext.jsx';
import { CATEGORIES, categoryOf, iconOf } from '../../lib/nodeMeta.js';

export default function NodePanel({ onAdd }) {
	const { nodeTypes } = useNodeTypes();
	const [query, setQuery] = useState('');

	const groups = useMemo(() => {
		const text = query.trim().toLowerCase();
		const found = nodeTypes.filter((item) => !text || `${item.label} ${item.type}`.toLowerCase().includes(text));
		return CATEGORIES.map((category) => ({
			category,
			items: found.filter((item) => categoryOf(item) === category),
		})).filter((group) => group.items.length > 0);
	}, [nodeTypes, query]);

	return (
		<aside className="node-panel" aria-label="Node palette">
			<div className="node-panel-head">
				<h3>Add node</h3>
				<div className="search">
					<Search size={14} aria-hidden="true" />
					<input
						type="search"
						placeholder="Search nodes"
						aria-label="Search nodes"
						value={query}
						onChange={(e) => setQuery(e.target.value)}
					/>
				</div>
			</div>
			<div className="node-panel-list">
				{groups.length === 0 && <p className="hint">No nodes found.</p>}
				{groups.map(({ category, items }) => (
					<section key={category} className="palette-group" aria-label={category}>
						<h4>{category}</h4>
						{items.map((item) => {
							const Icon = iconOf(item);
							return (
								<button
									key={item.type}
									type="button"
									className="palette-item"
									title="Click to add or drag to the canvas"
									onClick={() => onAdd(item)}
									draggable
									onDragStart={(e) => e.dataTransfer.setData('application/node-type', item.type)}
								>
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
		</aside>
	);
}
