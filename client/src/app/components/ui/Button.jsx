import { Loader2 } from 'lucide-react';

// variant: primary | secondary | danger | ghost. The icon buttons need an aria-label.
export default function Button({
	variant = 'secondary',
	size,
	icon: Icon,
	loading = false,
	disabled,
	className = '',
	children,
	type = 'button',
	...rest
}) {
	const classes = ['btn', `btn-${variant}`, size && `btn-${size}`, !children && 'btn-icon', className]
		.filter(Boolean)
		.join(' ');
	return (
		<button type={type} className={classes} disabled={disabled || loading} aria-busy={loading || undefined} {...rest}>
			{loading ? <Loader2 size={14} className="spin" aria-hidden="true" /> : Icon && <Icon size={14} aria-hidden="true" />}
			{children}
		</button>
	);
}
