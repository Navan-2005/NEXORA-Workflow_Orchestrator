export default function Toggle({ checked, onChange, label, disabled }) {
	return (
		<label className="toggle">
			<input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
			<span className="toggle-track" aria-hidden="true" />
			<span className="toggle-text">{label}</span>
		</label>
	);
}
