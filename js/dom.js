// textContent only, so customer-provided names are never parsed as HTML.
export function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function smallButton(text, onClick) {
  const button = el('button', 'btn secondary small', text);
  button.type = 'button';
  button.addEventListener('click', () => onClick(button));
  return button;
}
