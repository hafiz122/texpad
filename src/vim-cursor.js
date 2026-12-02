export function attachCursorTrail({ view, cm, shell, canvas, color }) {
  const context = canvas.getContext('2d');
  if (!context) return null;

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let target = null;
  let position = null;
  let measureFrame = 0;
  let animationFrame = 0;
  let lastTime = 0;
  let snapNext = false;
  let destroyed = false;
  let width = 0;
  let height = 0;

  function hide() {
    cancelAnimationFrame(measureFrame);
    cancelAnimationFrame(animationFrame);
    measureFrame = animationFrame = 0;
    lastTime = 0;
    snapNext = false;
    position = target = null;
    shell.classList.remove('smooth-cursor-active');
    context.clearRect(0, 0, width, height);
  }

  function draw() {
    const headX = position.x + position.width / 2;
    const headY = position.y + position.height / 2;
    const tailGap = Math.hypot(headX - position.tailX, headY - position.tailY);
    context.clearRect(0, 0, width, height);
    if (tailGap > 2) {
      const gradient = context.createLinearGradient(position.tailX, position.tailY, headX, headY);
      gradient.addColorStop(0, color + '00');
      gradient.addColorStop(1, color + '47');
      context.strokeStyle = gradient;
      context.lineWidth = Math.max(3, position.width);
      context.beginPath();
      context.moveTo(position.tailX, position.tailY);
      context.lineTo(headX, headY);
      context.stroke();
    }
    if (target.insertMode) {
      context.fillStyle = color;
      context.fillRect(position.x, position.y, 2, position.height);
    } else {
      context.fillStyle = color + '47';
      context.fillRect(position.x, position.y, position.width, position.height);
      context.strokeStyle = color;
      context.lineWidth = 1;
      context.strokeRect(position.x + 0.5, position.y + 0.5, position.width - 1, position.height - 1);
    }
    return tailGap;
  }

  function animate(time) {
    animationFrame = 0;
    if (!target) return;
    const elapsed = lastTime ? Math.min(time - lastTime, 48) : 16.7;
    lastTime = time;
    const headEase = 1 - Math.exp(-elapsed / 52);
    const tailEase = 1 - Math.exp(-elapsed / 86);
    for (const key of ['x', 'y', 'width', 'height']) {
      position[key] += (target[key] - position[key]) * headEase;
    }
    position.tailX += (position.x + position.width / 2 - position.tailX) * tailEase;
    position.tailY += (position.y + position.height / 2 - position.tailY) * tailEase;
    const tailGap = draw();
    if (Math.hypot(target.x - position.x, target.y - position.y) > 0.15 || tailGap > 0.3
      || Math.abs(target.width - position.width) > 0.15 || Math.abs(target.height - position.height) > 0.15) {
      animationFrame = requestAnimationFrame(animate);
    }
  }

  function measure() {
    measureFrame = 0;
    if (!view.hasFocus || reducedMotion.matches) return hide();
    const bounds = canvas.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return hide();
    const caret = view.coordsAtPos(view.state.selection.main.head);
    if (!caret) return hide();
    width = bounds.width;
    height = bounds.height;
    const ratio = Math.min(window.devicePixelRatio || 1, 3);
    const pixelWidth = Math.max(1, Math.round(width * ratio));
    const pixelHeight = Math.max(1, Math.round(height * ratio));
    if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
    if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
    context.setTransform(pixelWidth / width, 0, 0, pixelHeight / height, 0, 0);
    const insertMode = Boolean(cm?.state.vim?.insertMode);
    target = {
      x: caret.left - bounds.left,
      y: caret.top - bounds.top,
      width: insertMode ? 2 : Math.max(7, view.defaultCharacterWidth),
      height: Math.max(12, caret.bottom - caret.top),
      insertMode,
    };
    if (!position || snapNext || Math.hypot(target.x - position.x, target.y - position.y) > 260) {
      position = { ...target, tailX: target.x + target.width / 2, tailY: target.y + target.height / 2 };
    }
    snapNext = false;
    shell.classList.add('smooth-cursor-active');
    if (!animationFrame) animationFrame = requestAnimationFrame(animate);
  }

  function update(snap = false) {
    if (destroyed) return;
    snapNext ||= snap;
    if (!measureFrame) measureFrame = requestAnimationFrame(measure);
  }

  const snap = () => update(true);
  const observer = new ResizeObserver(snap);
  observer.observe(shell);
  view.dom.addEventListener('focusin', snap);
  view.dom.addEventListener('focusout', hide);
  view.scrollDOM.addEventListener('scroll', snap, { passive: true });
  reducedMotion.addEventListener('change', snap);
  cm?.on('vim-mode-change', snap);
  snap();

  return {
    update,
    setColor(value) { color = value; snap(); },
    destroy() {
      destroyed = true;
      observer.disconnect();
      view.dom.removeEventListener('focusin', snap);
      view.dom.removeEventListener('focusout', hide);
      view.scrollDOM.removeEventListener('scroll', snap);
      reducedMotion.removeEventListener('change', snap);
      cm?.off('vim-mode-change', snap);
      hide();
    },
  };
}
