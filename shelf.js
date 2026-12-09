function floatingCover(button) {
  const rect = button.getBoundingClientRect();
  const copy = button.cloneNode(true);
  copy.removeAttribute('data-book-id');
  copy.classList.remove('arriving');
  copy.classList.add('floating-cover');
  copy.tabIndex = -1;
  copy.inert = true;
  copy.setAttribute('aria-hidden', 'true');
  Object.assign(copy.style, { left: rect.left + 'px', top: rect.top + 'px',
    width: rect.width + 'px', height: rect.height + 'px' });
  document.body.append(copy);
  return copy;
}

export function bindShelf(shelf, { open, move }) {
  let gesture;
  let opening;
  let suppressClick = false;
  let scrollFrame;

  function buttons() { return [...shelf.querySelectorAll('[data-book-id]')]; }

  function dropPoint() {
    const { x, y, button, copy, startX, startY } = gesture;
    copy.style.transform = 'translate(' + (x - startX) + 'px,' + (y - startY - 6) + 'px) rotate(-3deg)';
    // Overlapping covers may have a hover z-index. The start of each visible
    // strip still identifies its slot, independently of the current paint order.
    const hit = document.elementFromPoint(x, y);
    let target = shelf.contains(hit) ? hit.closest('[data-book-id]') : null;
    while (target) {
      const next = target.parentElement.nextElementSibling?.querySelector('[data-book-id]');
      if (!next) break;
      const rect = next.getBoundingClientRect();
      if (x < rect.left || y < rect.top || y > rect.bottom) break;
      target = next;
    }
    gesture.target?.classList.remove('drop-slot');
    gesture.target = target === button ? null : target;
    gesture.target?.classList.add('drop-slot');
  }

  function autoScroll() {
    if (!gesture?.copy) return;
    const edge = 48;
    const { y } = gesture;
    const delta = y < edge ? -10 : y > innerHeight - edge ? 10 : 0;
    if (delta) {
      window.scrollBy(0, delta);
      dropPoint();
    }
    scrollFrame = requestAnimationFrame(autoScroll);
  }

  function startDrag() {
    if (!gesture || !shelf.contains(gesture.button)) return;
    gesture.copy = floatingCover(gesture.button);
    gesture.button.classList.add('moving');
    shelf.classList.add('reordering');
    dropPoint();
    scrollFrame = requestAnimationFrame(autoScroll);
  }

  function start(button, x, y, touch) {
    suppressClick = false;
    if (!button || opening || gesture || shelf.children.length < 2) return;
    gesture = { button, startX: x, startY: y, x, y, touch };
    if (touch) gesture.timer = setTimeout(startDrag, 360);
  }

  function track(x, y, event) {
    if (!gesture) return;
    gesture.x = x;
    gesture.y = y;
    if (!gesture.copy && Math.hypot(x - gesture.startX, y - gesture.startY) > 8) {
      if (gesture.touch) { finish(false); return; } // A swipe before the long press scrolls normally.
      startDrag();
    }
    if (gesture?.copy) {
      if (event.cancelable) event.preventDefault();
      dropPoint();
    }
  }

  function finish(apply) {
    if (!gesture) return;
    const { button, target, copy, timer } = gesture;
    gesture = null;
    clearTimeout(timer);
    cancelAnimationFrame(scrollFrame);
    if (!copy) return;
    suppressClick = true;
    copy.remove();
    button.classList.remove('moving');
    shelf.classList.remove('reordering');
    target?.classList.remove('drop-slot');
    if (apply && target) move(button.dataset.bookId, target.dataset.bookId);
  }

  shelf.addEventListener('pointerdown', event => {
    if (event.pointerType !== 'touch' && event.isPrimary && event.button === 0)
      start(event.target.closest('[data-book-id]'), event.clientX, event.clientY, false);
  });
  window.addEventListener('pointermove', event => {
    if (gesture && !gesture.touch && event.isPrimary) track(event.clientX, event.clientY, event);
  });
  window.addEventListener('pointerup', event => { if (gesture && !gesture.touch && event.isPrimary) finish(true); });
  window.addEventListener('pointercancel', () => { if (gesture && !gesture.touch) finish(false); });
  shelf.addEventListener('touchstart', event => {
    if (event.touches.length !== 1) { finish(false); return; }
    const finger = event.touches[0];
    start(event.target.closest('[data-book-id]'), finger.clientX, finger.clientY, true);
  }, { passive: true });
  shelf.addEventListener('touchmove', event => {
    if (!gesture?.touch) return;
    if (event.touches.length !== 1) { finish(false); return; }
    const finger = event.touches[0];
    track(finger.clientX, finger.clientY, event);
  }, { passive: false });
  shelf.addEventListener('touchend', event => {
    if (!gesture?.touch) return;
    if (gesture.copy && event.cancelable) event.preventDefault();
    finish(true);
  }, { passive: false });
  shelf.addEventListener('touchcancel', () => finish(false));
  shelf.addEventListener('contextmenu', event => { if (gesture?.touch) event.preventDefault(); });
  shelf.addEventListener('dragstart', event => event.preventDefault());
  window.addEventListener('blur', () => finish(false));
  shelf.addEventListener('keydown', event => {
    const button = event.target.closest('[data-book-id]');
    if (!button) return;
    if (event.key === 'Escape') { finish(false); return; }
    if (!event.altKey || !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    const all = buttons();
    const target = all[all.indexOf(button) + (event.key === 'ArrowLeft' ? -1 : 1)];
    if (target) move(button.dataset.bookId, target.dataset.bookId);
  });
  shelf.addEventListener('click', async event => {
    const button = event.target.closest('[data-book-id]');
    if (suppressClick && event.detail) { suppressClick = false; return; }
    if (!button || opening) return;
    if (button.animate && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      opening = floatingCover(button);
      button.classList.add('lifting');
      try {
        await opening.animate([
          { transform: 'perspective(550px) translateZ(0)' },
          { transform: 'perspective(550px) translateY(-16px) translateZ(48px) rotateY(-8deg)', offset: .45 },
          { transform: 'perspective(550px) translateY(-21px) translateZ(115px)' },
        ], { duration: 320, easing: 'cubic-bezier(.22,.72,.3,1)', fill: 'forwards' }).finished;
      } finally {
        opening.remove();
        opening = null;
        button.classList.remove('lifting');
      }
    }
    if (button.isConnected && shelf.getClientRects().length && !document.querySelector('dialog[open]')) open(button.dataset.bookId);
  });
}
