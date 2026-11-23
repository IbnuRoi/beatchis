/**
 * Synchronizes ARIA invalid state and aria-describedby error linking
 * with CSS :user-invalid so errors appear and announce only after interaction.
 */
export function attachFormValidationSync(root: HTMLElement): () => void {
  const flagged = new WeakSet<Element>();
  const announced = new WeakSet<Element>();

  const announcer = document.createElement('div');
  announcer.setAttribute('aria-live', 'polite');
  announcer.className = 'visually-hidden';
  document.body.append(announcer);

  let announceTimer: number | undefined;
  let announcedField: Element | undefined;

  const linkError = (el: HTMLElement, shown: boolean) => {
    const errorId = el.dataset.error;
    if (!errorId) return;
    const ids = (el.getAttribute('aria-describedby') || '')
      .split(/\s+/)
      .filter((id) => id && id !== errorId);
    if (shown) ids.push(errorId);
    if (ids.length) el.setAttribute('aria-describedby', ids.join(' '));
    else el.removeAttribute('aria-describedby');
  };

  const spokenText = (node: HTMLElement) => {
    const copy = node.cloneNode(true) as HTMLElement;
    copy.querySelectorAll('[aria-hidden="true"]').forEach((n) => n.remove());
    copy.querySelectorAll('[role="img"][aria-label]').forEach((n) => {
      n.replaceWith(`${n.getAttribute('aria-label')}: `);
    });
    return (copy.textContent || '').replace(/\s+/g, ' ').trim();
  };

  const announceError = (el: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement) => {
    const errorId = el.dataset.error;
    if (!errorId) return;
    const errorEl = document.getElementById(errorId);
    if (!errorEl) return;
    const label = el.labels?.[0] ? `${spokenText(el.labels[0])}: ` : '';
    window.clearTimeout(announceTimer);
    announcer.textContent = '';
    announcedField = el;
    announceTimer = window.setTimeout(() => {
      announcer.textContent = label + spokenText(errorEl);
    }, 500);
  };

  const syncAria = (target: EventTarget | null, announce = false) => {
    if (!(target instanceof HTMLElement)) return;
    if (!target.matches('input, select, textarea')) return;

    const field = target as HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
    let isInvalid = false;
    try {
      isInvalid = field.matches(':user-invalid');
    } catch {
      isInvalid = !field.validity.valid;
    }

    if (isInvalid) {
      if (announce && !announced.has(field)) {
        announceError(field);
        announced.add(field);
      }
      field.setAttribute('aria-invalid', 'true');
      linkError(field, true);
      flagged.add(field);
    } else if (flagged.has(field) || field.getAttribute('aria-invalid') !== 'true') {
      field.setAttribute('aria-invalid', 'false');
      linkError(field, false);
      flagged.delete(field);
      announced.delete(field);
      if (announcedField === field) {
        window.clearTimeout(announceTimer);
        announcer.textContent = '';
      }
    }
  };

  root.querySelectorAll('input, select, textarea').forEach((el) => syncAria(el));

  const onBlur = (e: Event) => syncAria(e.target, true);
  const onInput = (e: Event) => {
    if (e.target instanceof HTMLElement && e.target.hasAttribute('aria-invalid')) {
      syncAria(e.target, false);
    }
  };
  const onChange = (e: Event) => syncAria(e.target, true);
  const onInvalid = (e: Event) => {
    if (e.target instanceof Element) announced.add(e.target);
    syncAria(e.target, false);
  };
  const onReset = (e: Event) => {
    if (!(e.target instanceof HTMLFormElement)) return;
    const form = e.target;
    window.setTimeout(() => {
      Array.from(form.elements).forEach((el) => syncAria(el));
    });
  };

  root.addEventListener('blur', onBlur, true);
  root.addEventListener('input', onInput);
  root.addEventListener('change', onChange, true);
  root.addEventListener('invalid', onInvalid, true);
  root.addEventListener('reset', onReset, true);

  return () => {
    window.clearTimeout(announceTimer);
    announcer.remove();
    root.removeEventListener('blur', onBlur, true);
    root.removeEventListener('input', onInput);
    root.removeEventListener('change', onChange, true);
    root.removeEventListener('invalid', onInvalid, true);
    root.removeEventListener('reset', onReset, true);
  };
}
