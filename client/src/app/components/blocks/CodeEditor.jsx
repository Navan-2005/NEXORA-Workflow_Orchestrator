import { useRef } from 'react';

// A plain textarea with a line number gutter. The gutter scrolls with the text.
export default function CodeEditor({ value, onChange, label, rows }) {
	const gutterRef = useRef(null);
	const lines = Math.max(1, value.split('\n').length);
	const numbers = Array.from({ length: lines }, (_, index) => index + 1).join('\n');

	return (
		<div className="code-editor" style={rows ? { height: 'auto', minHeight: 0 } : undefined}>
			<pre className="code-gutter" ref={gutterRef} aria-hidden="true">
				{numbers}
			</pre>
			<textarea
				className="code-input"
				aria-label={label}
				rows={rows}
				wrap="off"
				spellCheck={false}
				value={value}
				onScroll={(e) => {
					if (gutterRef.current) gutterRef.current.scrollTop = e.target.scrollTop;
				}}
				onChange={(e) => onChange(e.target.value)}
			/>
		</div>
	);
}
