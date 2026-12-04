import { el } from './dom';

interface Step {
  label: string;
  panel: HTMLElement;
}

/** Arrow tab row over the processing steps. One step panel shows at a time; hidden panels keep their state. */
export function createStepTabs(steps: Step[], initial: number) {
  const tabs = steps.map((s, i) =>
    el(
      'button',
      { type: 'button', role: 'tab', id: `step-tab-${i}`, 'aria-controls': `step-panel-${i}`, class: 'step-tab' },
      el('span', { class: 'step-tab-num', 'aria-hidden': 'true' }, String(i + 1).padStart(2, '0')),
      s.label,
    ),
  );
  const panels = steps.map((s, i) => el('div', { role: 'tabpanel', id: `step-panel-${i}`, 'aria-labelledby': `step-tab-${i}` }, s.panel));

  function select(index: number, focus = false): void {
    tabs.forEach((tab, i) => {
      const on = i === index;
      tab.setAttribute('aria-selected', String(on));
      tab.tabIndex = on ? 0 : -1;
      panels[i]!.hidden = !on;
    });
    if (focus) tabs[index]!.focus();
  }

  tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => select(i));
    // Arrow keys, Home and End move between tabs (WAI-ARIA tabs pattern).
    tab.addEventListener('keydown', (e) => {
      const last = tabs.length - 1;
      const next = { ArrowRight: i === last ? 0 : i + 1, ArrowLeft: i === 0 ? last : i - 1, Home: 0, End: last }[e.key];
      if (next === undefined) return;
      e.preventDefault();
      select(next, true);
    });
  });

  select(initial);
  return {
    element: el('div', { class: 'flex flex-col gap-4' }, el('div', { role: 'tablist', 'aria-label': 'Project steps', class: 'step-tabs' }, ...tabs), ...panels),
    select,
  };
}
