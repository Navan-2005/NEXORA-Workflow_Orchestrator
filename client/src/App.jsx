import { Navigate, Route, Routes } from 'react-router-dom';
import MainLayout from './app/layouts/MainLayout.jsx';
import ProtectedRoute from './app/components/ProtectedRoute.jsx';
import SigninView from './app/views/SigninView.jsx';
import SignupView from './app/views/SignupView.jsx';
import WorkflowsView from './app/views/WorkflowsView.jsx';
import CredentialsView from './app/views/CredentialsView.jsx';
import WorkflowView from './app/views/WorkflowView.jsx';
import HistoryView from './app/views/HistoryView.jsx';
import BlocksView from './app/views/BlocksView.jsx';
import NotFoundView from './app/views/NotFoundView.jsx';

export default function App() {
	return (
		<Routes>
			<Route path="/signin" element={<SigninView />} />
			<Route path="/signup" element={<SignupView />} />
			<Route element={<ProtectedRoute />}>
				<Route element={<MainLayout />}>
					<Route path="/" element={<Navigate to="/workflows" replace />} />
					<Route path="/workflows" element={<WorkflowsView />} />
					<Route path="/workflows/:id" element={<WorkflowView />} />
					<Route path="/workflows/:id/history" element={<HistoryView />} />
					<Route path="/blocks" element={<BlocksView />} />
					<Route path="/credentials" element={<CredentialsView />} />
				</Route>
			</Route>
			<Route path="*" element={<NotFoundView />} />
		</Routes>
	);
}
