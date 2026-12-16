import { createContext, useCallback, useContext, useMemo, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import Modal from './Modal.jsx';
import Button from './Button.jsx';

const FeedbackContext = createContext(null);

const ICONS = { success: CheckCircle2, error: AlertCircle, info: Info };

// Toast messages and a promise based confirm dialog. Use it instead of window.confirm.
export function FeedbackProvider({ children }) {
	const [toasts, setToasts] = useState([]);
	const [dialog, setDialog] = useState(null);
	const counter = useRef(0);

	const dismiss = useCallback((id) => setToasts((current) => current.filter((item) => item.id !== id)), []);

	const push = useCallback(
		(kind, message) => {
			counter.current += 1;
			const id = counter.current;
			setToasts((current) => [...current.slice(-3), { id, kind, message }]);
			setTimeout(() => dismiss(id), kind === 'error' ? 7000 : 3500);
		},
		[dismiss],
	);

	const confirm = useCallback(
		(options) => new Promise((resolve) => setDialog({ ...options, resolve })),
		[],
	);

	const api = useMemo(
		() => ({
			success: (message) => push('success', message),
			error: (message) => push('error', message),
			info: (message) => push('info', message),
			confirm,
		}),
		[push, confirm],
	);

	const answer = (value) => {
		dialog.resolve(value);
		setDialog(null);
	};

	return (
		<FeedbackContext.Provider value={api}>
			{children}
			<div className="toasts" aria-live="polite">
				{toasts.map((item) => {
					const Icon = ICONS[item.kind];
					return (
						<div key={item.id} className={`toast toast-${item.kind}`} role={item.kind === 'error' ? 'alert' : 'status'}>
							<Icon size={16} aria-hidden="true" />
							<span>{item.message}</span>
							<button type="button" className="btn btn-ghost btn-icon btn-sm" aria-label="Dismiss message" onClick={() => dismiss(item.id)}>
								<X size={14} aria-hidden="true" />
							</button>
						</div>
					);
				})}
			</div>
			{dialog && (
				<Modal
					title={dialog.title || 'Are you sure?'}
					width={420}
					onClose={() => answer(false)}
					footer={
						<>
							<Button variant="secondary" onClick={() => answer(false)}>
								Cancel
							</Button>
							<Button variant={dialog.danger === false ? 'primary' : 'danger'} onClick={() => answer(true)} data-autofocus>
								{dialog.confirmLabel || 'Confirm'}
							</Button>
						</>
					}
				>
					<p className="modal-text">{dialog.message}</p>
				</Modal>
			)}
		</FeedbackContext.Provider>
	);
}

export const useFeedback = () => useContext(FeedbackContext);
