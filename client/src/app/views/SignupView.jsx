import { useAuth } from '../stores/AuthContext.jsx';
import AuthForm from '../components/AuthForm.jsx';

export default function SignupView() {
	const { register } = useAuth();
	return (
		<AuthForm
			title="Create account"
			submitLabel="Sign up"
			onSubmit={register}
			altText="Already registered?"
			altLink="/signin"
			altLabel="Sign in"
		/>
	);
}
