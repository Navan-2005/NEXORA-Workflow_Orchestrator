import { Children, cloneElement, isValidElement, useId } from 'react';

// A label, one control, help text and error text. A native control gets its id and aria links here.
export default function Field({ label, help, error, action, children, className = '' }) {
	const id = useId();
	const helpId = `${id}-help`;
	const errorId = `${id}-error`;
	const child = Children.count(children) === 1 ? Children.toArray(children)[0] : null;
	const native = isValidElement(child) && typeof child.type === 'string';
	const describedBy = [help && helpId, error && errorId].filter(Boolean).join(' ') || undefined;
	const control = native
		? cloneElement(child, {
				id: child.props.id || id,
				'aria-describedby': describedBy,
				'aria-invalid': error ? true : undefined,
			})
		: children;

	return (
		<div className={`field ${error ? 'has-error' : ''} ${className}`}>
			{(label || action) && (
				<div className="field-head">
					{label && (
						<label className="field-label" htmlFor={native ? child.props.id || id : undefined}>
							{label}
						</label>
					)}
					{action}
				</div>
			)}
			{control}
			{help && (
				<p className="field-help" id={helpId}>
					{help}
				</p>
			)}
			{error && (
				<p className="field-error" id={errorId} role="alert">
					{error}
				</p>
			)}
		</div>
	);
}
