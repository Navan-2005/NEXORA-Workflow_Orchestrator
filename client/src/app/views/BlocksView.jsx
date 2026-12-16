import { useEffect, useMemo, useState } from 'react';
import { Box, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { createBlock, deleteBlock, listBlocks, resetBlock, updateBlock } from '../api/blocks.js';
import BlockEditor from '../components/blocks/BlockEditor.jsx';
import Button from '../components/ui/Button.jsx';
import { useFeedback } from '../components/ui/Feedback.jsx';
import { iconOf } from '../lib/nodeMeta.js';

export default function BlocksView() {
	const [blocks, setBlocks] = useState(null);
	const [editing, setEditing] = useState(null);
	const [error, setError] = useState('');
	const [query, setQuery] = useState('');
	const feedback = useFeedback();

	const load = () =>
		listBlocks()
			.then(setBlocks)
			.catch((err) => {
				setBlocks((current) => current || []);
				setError(err.message);
			});

	useEffect(() => {
		load();
	}, []);

	const visible = useMemo(() => {
		const text = query.trim().toLowerCase();
		return (blocks || []).filter((block) => !text || `${block.label} ${block.type}`.toLowerCase().includes(text));
	}, [blocks, query]);

	const handleSave = async (block, isNew) => {
		if (isNew) await createBlock(block);
		else await updateBlock(block.type, block);
		setEditing(null);
		feedback.success('Block saved.');
		await load();
	};

	const handleReset = async (block) => {
		await resetBlock(block.type);
		setEditing(null);
		feedback.success('Block reset.');
		await load();
	};

	const handleDelete = async (block) => {
		const ok = await feedback.confirm({
			title: 'Delete block?',
			message: `Delete block "${block.label}"? You cannot undo this.`,
			confirmLabel: 'Delete',
		});
		if (!ok) return;
		setError('');
		try {
			await deleteBlock(block.type);
			feedback.success('Block deleted.');
			await load();
		} catch (err) {
			setError(err.message);
			feedback.error(err.message);
		}
	};

	if (editing) {
		return <BlockEditor block={editing.block} blocks={blocks} isNew={editing.isNew} onSave={handleSave} onCancel={() => setEditing(null)} onReset={handleReset} />;
	}

	return (
		<section>
			<div className="page-head">
				<h1>Blocks</h1>
				<div className="search">
					<Search size={14} aria-hidden="true" />
					<input type="search" placeholder="Search blocks" aria-label="Search blocks" value={query} onChange={(e) => setQuery(e.target.value)} />
				</div>
				<Button variant="primary" icon={Plus} onClick={() => setEditing({ isNew: true, block: null })}>
					New block
				</Button>
			</div>
			{error && (
				<p className="banner banner-error" role="alert">
					{error}
				</p>
			)}
			{blocks === null && <p className="muted">Loading...</p>}
			{blocks && visible.length === 0 && (
				<div className="empty">
					<Box size={32} aria-hidden="true" />
					<h3>{query ? 'No blocks found' : 'No blocks yet'}</h3>
					<p>{query ? 'Try a different search.' : 'Create a block to start.'}</p>
				</div>
			)}
			<ul className="block-grid">
				{visible.map((block) => {
					const Icon = iconOf(block);
					return (
						<li key={block.type} className="card block-card">
							<div className="block-card-head">
								<span className="icon-tile" style={{ '--c': block.color }}>
									<Icon size={16} aria-hidden="true" />
								</span>
								<div className="text">
									<strong title={block.label}>{block.label}</strong>
									<small>{block.type}</small>
								</div>
							</div>
							<div className="block-card-foot">
								<span className="badge">{block.builtin ? 'Built-in' : 'Custom'}</span>
								{!block.builtin && (
									<div className="block-card-actions">
										<Button size="sm" icon={Pencil} aria-label={`Edit block ${block.label}`} onClick={() => setEditing({ isNew: false, block })}>
											Edit
										</Button>
										<Button size="sm" variant="ghost" className="danger-text" icon={Trash2} aria-label={`Delete block ${block.label}`} onClick={() => handleDelete(block)}>
											Delete
										</Button>
									</div>
								)}
							</div>
						</li>
					);
				})}
			</ul>
		</section>
	);
}
