// The 1→6 flow, shown at the top of every project screen inside the shell.
import { h } from '../ui.js';
import { t } from '../i18n.js';

export const STEPS = [
  ['cast', 'Cast', (id) => `/new/${id}/cast`],
  ['style', 'Style', (id) => `/new/${id}/style`],
  ['idea', 'Idea', (id) => `/new/${id}/idea`],
  ['generate', 'Generate', (id) => `/director/${id}`],
  ['premiere', 'Premiere', (id) => `/p/${id}?tab=episodes`],
  ['share', 'Share', (id) => `/p/${id}?tab=share`],
];

export function stepper(project, here) {
  const done = Object.fromEntries((project.steps || []).map((s) => [s.key, s.done]));
  const reachable = {
    cast: true, style: true, idea: Boolean(project.genre), generate: Boolean(project.interview),
    premiere: Boolean(project.series), share: (project.episodes || []).some((e) => e.status === 'ready' || e.renderedAt),
  };
  return h('nav', { class: 'stepper', 'aria-label': t('Steps') }, ...STEPS.map(([key, label, href], i) => {
    const cls = key === here ? 'current' : done[key] ? 'done' : '';
    const inner = [h('span', { class: 'dot' }, done[key] && key !== here ? '✓' : String(i + 1)), t(label)];
    const canOpen = reachable[key] && (project.isOwner !== false || key === 'premiere' || key === 'share');
    return canOpen
      ? h('a', { class: cls, href: href(project.id), 'aria-current': key === here ? 'step' : null }, ...inner)
      : h('span', { class: `st ${cls}`, 'aria-disabled': 'true' }, ...inner);
  }));
}
