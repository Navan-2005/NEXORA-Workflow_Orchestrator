import { useAuth } from '../stores/AuthContext.jsx';
import AuthForm from '../components/AuthForm.jsx';

export default function SigninView() {
	const { login } = useAuth();
	return (
		<AuthForm
			title="Sign in"
			submitLabel="Sign in"
			onSubmit={login}
			altText="No account?"
			altLink="/signup"
			altLabel="Sign up"
		/>
	);
}
