export function setupUserMenu(control) {
  const toggle = control.querySelector('.user-toggle');
  const menu = control.querySelector('.user-menu');
  const compact = window.matchMedia('(max-width: 639px)');
  const grip = menu.querySelector('.user-grip');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let exitAnimation;
  let dragStart;
  let dragged = false;
  let search = '';
  let searchTime = 0;

  const items = () => [...menu.querySelectorAll('.user-action, [data-theme-choice][aria-pressed="true"]')]
    .filter(item => !item.closest('[hidden]') && !item.disabled);

  function closeMenu(returnFocus) {
    exitAnimation = undefined;
    delete menu.dataset.closing;
    resetDrag();
    menu.close();
    toggle.setAttribute('aria-expanded', 'false');
    if (returnFocus) toggle.focus({ preventScroll: true });
  }

  function showMenu(open, returnFocus = false, animate = true) {
    if (open && exitAnimation) {
      exitAnimation = undefined;
      delete menu.dataset.closing;
      resetDrag();
    }
    if (open === menu.open) return;
    if (open) {
      search = '';
      if (compact.matches) menu.showModal();
      else menu.show();
      toggle.setAttribute('aria-expanded', 'true');
      items()[0]?.focus({ preventScroll: true });
      return;
    }
    if (animate && exitAnimation) return;
    if (!animate || !compact.matches || reducedMotion.matches || !menu.getAnimations) {
      closeMenu(returnFocus);
      return;
    }
    menu.dataset.closing = '';
    const animation = menu.getAnimations().find(item => item.animationName === 'user-sheet-out');
    if (!animation) {
      closeMenu(returnFocus);
      return;
    }
    exitAnimation = animation;
    const finish = () => { if (exitAnimation === animation) closeMenu(returnFocus); };
    animation.finished.then(finish, finish);
  }

  toggle.addEventListener('click', () => showMenu(!menu.open));
  toggle.addEventListener('keydown', event => {
    if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
    event.preventDefault();
    showMenu(true);
    const actions = items();
    actions[event.key === 'ArrowDown' ? 0 : actions.length - 1]?.focus();
  });
  menu.addEventListener('cancel', event => {
    event.preventDefault();
    showMenu(false, true);
  });
  compact.addEventListener('change', () => showMenu(false, true, false));
  control.addEventListener('focusout', event => {
    if (!compact.matches && event.relatedTarget && !control.contains(event.relatedTarget)) showMenu(false);
  });
  document.addEventListener('pointerdown', event => {
    if (!menu.open) return;
    if (!compact.matches) {
      if (!control.contains(event.target)) showMenu(false);
      return;
    }
    const { left, right, top, bottom } = menu.getBoundingClientRect();
    if (event.target === menu && (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom)) {
      showMenu(false, true);
    }
  });
  menu.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      event.preventDefault();
      showMenu(false, true);
      return;
    }
    const actions = items();
    const index = actions.indexOf(document.activeElement);
    const themeTarget = event.target.closest('[data-theme-choice]');
    if (themeTarget && ['ArrowLeft', 'ArrowRight'].includes(event.key)) {
      const options = [...menu.querySelectorAll('[data-theme-choice]')];
      const step = event.key === 'ArrowRight' ? 1 : -1;
      const next = options[(options.indexOf(themeTarget) + step + options.length) % options.length];
      event.preventDefault();
      next.focus();
      next.click();
      return;
    }
    let next;
    if (event.key === 'ArrowDown') next = actions[(index + 1) % actions.length];
    else if (event.key === 'ArrowUp') next = actions[index <= 0 ? actions.length - 1 : index - 1];
    else if (event.key === 'Home') next = actions[0];
    else if (event.key === 'End') next = actions.at(-1);
    else if (event.key.length === 1 && event.key.trim() && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const letter = event.key.toLocaleLowerCase('tr');
      search = performance.now() - searchTime < 500 ? search + letter : letter;
      searchTime = performance.now();
      next = [...actions.slice(index + 1), ...actions.slice(0, index + 1)]
        .find(item => (item.getAttribute('aria-label') ?? item.textContent).trim().toLocaleLowerCase('tr').startsWith(search));
    }
    if (next) {
      event.preventDefault();
      next.focus();
    }
  });
  function resetDrag() {
    dragStart = undefined;
    delete menu.dataset.dragging;
    menu.style.removeProperty('--sheet-drag');
  }

  grip.addEventListener('click', event => {
    if (!event.detail || !dragged) showMenu(false, true);
  });
  grip.addEventListener('pointerdown', event => {
    dragged = false;
    if (event.pointerType === 'mouse') return;
    dragStart = event.clientY;
    menu.dataset.dragging = '';
    grip.setPointerCapture(event.pointerId);
  });
  grip.addEventListener('pointermove', event => {
    if (dragStart === undefined || reducedMotion.matches) return;
    menu.style.setProperty('--sheet-drag', `${Math.max(0, event.clientY - dragStart)}px`);
  });
  grip.addEventListener('pointerup', event => {
    if (dragStart === undefined) return;
    const distance = event.clientY - dragStart;
    dragged = Math.abs(distance) > 8;
    dragStart = undefined;
    if (distance > 55) showMenu(false, true);
    else resetDrag();
  });
  grip.addEventListener('pointercancel', resetDrag);

  return () => showMenu(false, true, false);
}
