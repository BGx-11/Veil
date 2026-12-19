import DOMPurify from 'dompurify';

export function sanitizeReaderHtml(content: string): string {
  return DOMPurify.sanitize(content, {
    FORBID_TAGS: ['style', 'iframe', 'form', 'input', 'button', 'video', 'audio'],
    FORBID_ATTR: ['style'],
  });
}
