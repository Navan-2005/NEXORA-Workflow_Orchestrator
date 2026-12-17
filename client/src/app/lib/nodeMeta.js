import { Box, Clock, Code, Globe, GitBranch, Mail, Merge, PencilLine, Play, Repeat, Send, Split, SquarePen, Timer, Variable, Webhook, Workflow, Zap } from 'lucide-react';

export const CATEGORIES = ['Triggers', 'Logic', 'Data', 'Communication', 'My blocks'];

// Group and icon of the built-in blocks. Other blocks use the fallbacks below.
const META = {
	trigger: { category: 'Triggers', icon: Play },
	webhook: { category: 'Triggers', icon: Webhook },
	schedule: { category: 'Triggers', icon: Clock },
	if: { category: 'Logic', icon: GitBranch },
	loop: { category: 'Logic', icon: Repeat },
	switch: { category: 'Logic', icon: Split },
	wait: { category: 'Logic', icon: Timer },
	merge: { category: 'Logic', icon: Merge },
	subworkflow: { category: 'Logic', icon: Workflow },
	http: { category: 'Data', icon: Globe },
	code: { category: 'Data', icon: Code },
	set: { category: 'Data', icon: PencilLine },
	variable: { category: 'Data', icon: Variable },
	setvariable: { category: 'Data', icon: SquarePen },
	email: { category: 'Communication', icon: Mail },
	emailjs: { category: 'Communication', icon: Send },
};

export function categoryOf(definition) {
	if (!definition) return 'Data';
	if (!definition.builtin) return 'My blocks';
	return META[definition.type]?.category || (definition.trigger ? 'Triggers' : 'Data');
}

export function iconOf(definition) {
	if (!definition) return Box;
	return META[definition.type]?.icon || (definition.trigger ? Zap : Box);
}
