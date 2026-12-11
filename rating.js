// Shared five-star control; retain the stored score rather than converting its scale.
export function bindRating(input) {
  const host = input.previousElementSibling;
  const max = Number(host.dataset.max);
  const step = max === 10 ? .5 : 1;
  const stars = document.createElement('div');
  stars.className = 'rating-stars';
  stars.setAttribute('role', 'slider');
  stars.setAttribute('aria-label', 'Puan');
  stars.setAttribute('aria-valuemin', '0');
  stars.setAttribute('aria-valuemax', String(max));
  stars.tabIndex = 0;
  const value = document.createElement('span');
  value.className = 'rating-value';
  value.setAttribute('aria-hidden', 'true');
  host.className = 'rating-control';
  host.append(stars, value);
  const glyphs = Array.from({length:5}, () => {
    const star = document.createElement('span');
    star.className = 'rating-star';
    star.setAttribute('aria-hidden', 'true');
    star.innerHTML = '<svg viewBox="0 0 24 24"><path d="m12 2 3.09 6.26L22 9.27l-5 4.87L18.18 21 12 17.77 5.82 21 7 14.14 2 9.27l6.91-1.01L12 2Z"/></svg><svg class="rating-fill" viewBox="0 0 24 24"><path d="m12 2 3.09 6.26L22 9.27l-5 4.87L18.18 21 12 17.77 5.82 21 7 14.14 2 9.27l6.91-1.01L12 2Z"/></svg>';
    stars.append(star);
    return star;
  });
  let current = 0;
  const label = n => n ? n.toLocaleString('tr-TR') + ' / ' + max : 'Puan yok';
  function draw(n) {
    glyphs.forEach((star,i) => star.style.setProperty('--fill', Math.min(100,Math.max(0,(n*5/max-i)*100))+'%'));
    value.textContent = label(n);
  }
  function set(n) {
    current = Math.min(max, Math.max(0, Number(n)||0));
    if (current > 0 && current < 1) current = 0;
    input.value = current ? String(current) : '';
    stars.setAttribute('aria-valuenow', String(current));
    stars.setAttribute('aria-valuetext', label(current));
    draw(current);
  }
  function at(x) {
    const rect = stars.getBoundingClientRect();
    return Math.min(max, Math.max(1, Math.ceil((x-rect.left)/rect.width*max/step)*step));
  }
  stars.addEventListener('pointermove', e => { if (e.pointerType === 'mouse') draw(at(e.clientX)); });
  stars.addEventListener('pointerleave', () => draw(current));
  stars.addEventListener('click', e => {
    const selected = at(e.clientX);
    set(selected === current ? 0 : selected);
    stars.focus({preventScroll:true});
  });
  stars.addEventListener('keydown', e => {
    const moves = {ArrowRight:Math.max(1,current+step),ArrowUp:Math.max(1,current+step),ArrowLeft:current-step,ArrowDown:current-step,Home:0,End:max,Delete:0,Backspace:0};
    if (!Object.hasOwn(moves,e.key)) return;
    e.preventDefault();
    set(moves[e.key]);
  });
  set(input.value);
  return {set};
}
