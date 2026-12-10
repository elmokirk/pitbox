const relative = 'synthetic-private/probe';
const absolute = 'C:/Synthetic/hidden-intake/probe';
export const unsafeIntakeNames = [relative, absolute, encodeURIComponent(absolute), 'ghp_' + 'x'.repeat(36), 'x'.repeat(129)];
export const deepIntakePath = ['synthetic-subpath', ...Array(8).fill('d'), 'notes.txt'].join('/');
