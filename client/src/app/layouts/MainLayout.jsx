import { Link, NavLink, Outlet, useMatch, useNavigate } from 'react-router-dom';
import { LogOut, Workflow } from 'lucide-react';
import { useAuth } from '../stores/AuthContext.jsx';
import Button from '../components/ui/Button.jsx';

export default function MainLayout() {
	const { user, logout } = useAuth();
	const navigate = useNavigate();
	const inEditor = useMatch('/workflows/:id');

	const handleLogout = () => {
		logout();
		navigate('/signin');
	};

	return (
		<div className="layout">
			<header className="header">
				<Link to="/workflows" className="brand">
					<span className="brand-logo">
						<Workflow size={16} aria-hidden="true" />
					</span>
					Nexora
				</Link>
				<nav className="nav" aria-label="Main">
					<NavLink to="/workflows">Workflows</NavLink>
					<NavLink to="/blocks">Blocks</NavLink>
					<NavLink to="/credentials">Credentials</NavLink>
				</nav>
				<div className="header-user">
					<span className="email" title={user.email}>
						{user.email}
					</span>
					<Button variant="secondary" size="sm" icon={LogOut} onClick={handleLogout}>
						Sign out
					</Button>
				</div>
			</header>
			<main className={`content${inEditor ? ' content-full' : ''}`}>
				<Outlet />
			</main>
		</div>
	);
}
