import { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

const FOCUSABLE =
	'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

// Only the top dialog reacts to the keyboard when dialogs are stacked.
const stack = [];

// Dark dialog with a backdrop, a focus trap, Esc to close and focus return.
export default function Modal({ title, onClose, children, footer, onSubmit, width = 460 }) {
	const panelRef = useRef(null);
	const closeRef = useRef(onClose);
	closeRef.current = onClose;
	const titleId = useId();

	useEffect(() => {
		const token = {};
		stack.push(token);
		const previous = document.activeElement;
		const panel = panelRef.current;
		const first = panel.querySelector('[data-autofocus]') || panel.querySelector('input, select, textarea') || panel.querySelector(FOCUSABLE);
		(first || panel).focus();

		const onKeyDown = (event) => {
			if (stack[stack.length - 1] !== token) return;
			if (event.key === 'Escape') {
				event.stopPropagation();
				closeRef.current?.();
				return;
			}
			if (event.key !== 'Tab') return;
			const items = [...panel.querySelectorAll(FOCUSABLE)].filter((el) => el.offsetParent !== null);
			if (items.length === 0) {
				event.preventDefault();
				return;
			}
			const firstItem = items[0];
			const lastItem = items[items.length - 1];
			if (event.shiftKey && (document.activeElement === firstItem || document.activeElement === panel)) {
				event.preventDefault();
				lastItem.focus();
			} else if (!event.shiftKey && document.activeElement === lastItem) {
				event.preventDefault();
				firstItem.focus();
			}
		};
		document.addEventListener('keydown', onKeyDown, true);
		return () => {
			document.removeEventListener('keydown', onKeyDown, true);
			stack.splice(stack.indexOf(token), 1);
			if (previous && document.contains(previous)) previous.focus();
		};
	}, []);

	const Panel = onSubmit ? 'form' : 'div';
	return createPortal(
		<div className="modal-overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
			<Panel
				ref={panelRef}
				className="modal"
				role="dialog"
				aria-modal="true"
				aria-labelledby={titleId}
				tabIndex={-1}
				style={{ maxWidth: width }}
				onSubmit={onSubmit}
			>
				<div className="modal-header">
					<h2 id={titleId}>{title}</h2>
					<button type="button" className="btn btn-ghost btn-icon" aria-label="Close dialog" onClick={onClose}>
						<X size={16} aria-hidden="true" />
					</button>
				</div>
				<div className="modal-body">{children}</div>
				{footer && <div className="modal-footer">{footer}</div>}
			</Panel>
		</div>,
		document.body,
	);
}
