export function readTextareaSelection(textarea) {
  const { selectionStart, selectionEnd, selectionDirection } = textarea;
  return selectionDirection === 'backward'
    ? { anchor: selectionEnd, head: selectionStart }
    : { anchor: selectionStart, head: selectionEnd };
}

export function restoreTextareaSelection(textarea, { anchor, head }) {
  if (anchor > head) textarea.setSelectionRange(head, anchor, 'backward');
  else textarea.setSelectionRange(anchor, head, anchor === head ? 'none' : 'forward');
}
