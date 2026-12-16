import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Workflow } from 'lucide-react';
import Button from './ui/Button.jsx';
import Field from './ui/Field.jsx';

export default function AuthForm({ title, submitLabel, onSubmit, altText, altLink, altLabel }) {
	const navigate = useNavigate();
	const [email, setEmail] = useState('');
	const [password, setPassword] = useState('');
	const [error, setError] = useState('');
	const [busy, setBusy] = useState(false);

	const handleSubmit = async (event) => {
		event.preventDefault();
		setError('');
		setBusy(true);
		try {
			await onSubmit(email, password);
			navigate('/workflows');
		} catch (err) {
			setError(err.message);
			setBusy(false);
		}
	};

	return (
		<div className="auth-page">
			<form className="card auth-form" onSubmit={handleSubmit}>
				<div className="brand">
					<span className="brand-logo">
						<Workflow size={16} aria-hidden="true" />
					</span>
					Workflow Automation
				</div>
				<h1>{title}</h1>
				{error && (
					<p className="banner banner-error" role="alert">
						{error}
					</p>
				)}
				<Field label="Email">
					<input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
				</Field>
				<Field label="Password">
					<input
						type="password"
						autoComplete="current-password"
						value={password}
						onChange={(e) => setPassword(e.target.value)}
						required
					/>
				</Field>
				<Button type="submit" variant="primary" loading={busy}>
					{submitLabel}
				</Button>
				<p className="muted">
					{altText} <Link to={altLink}>{altLabel}</Link>
				</p>
			</form>
		</div>
	);
}
