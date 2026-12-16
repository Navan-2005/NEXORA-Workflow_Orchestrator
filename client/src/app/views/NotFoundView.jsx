import { Link } from 'react-router-dom';

export default function NotFoundView() {
	return (
		<div className="center">
			<h1>Page not found</h1>
			<Link to="/workflows">Go to workflows</Link>
		</div>
	);
}
