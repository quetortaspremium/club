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

// A table cell; the label is shown next to the value on phones, where the header is hidden.
export function cell(label, ...content) {
  const td = el('td');
  if (label) td.dataset.label = label;
  td.append(...content.map((item) => (item instanceof Node ? item : String(item))));
  return td;
}

export function emptyRow(columns, text) {
  const row = el('tr');
  const td = el('td', 'muted', text);
  td.colSpan = columns;
  row.append(td);
  return row;
}
