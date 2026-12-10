const clean = (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : '';
export function classification(book) {
  const result = {};
  for (const key of ['genre', 'language']) {
    const value = clean(book[key], 100);
    if (value) result[key] = value;
  }
  const raw = Array.isArray(book.tags) ? book.tags : typeof book.tags === 'string' ? book.tags.split(',') : [];
  const tags = [...new Map(raw.map(tag => clean(tag, 60)).filter(Boolean).map(tag => [tag.toLocaleLowerCase('tr'), tag])).values()].slice(0, 40);
  if (tags.length) result.tags = tags;
  return result;
}
export function readingDetails(book) {
  const result = classification(book);
  for (const key of ['notes', 'review']) {
    const value = clean(book[key], 20000);
    if (value) result[key] = value;
  }
  const rating = Number(book.rating || 0);
  if (!Number.isInteger(rating) || rating < 0 || rating > 5) throw new Error('Puan 1–5 arasında olmalı.');
  if (rating) result.rating = rating;
  if (book.quotes !== undefined) {
    if (!Array.isArray(book.quotes) || book.quotes.length > 500) throw new Error('Alıntı listesi geçersiz.');
    const quotes = book.quotes.map(quote => {
      const text = clean(quote?.text, 5000);
      const page = quote?.page == null || quote.page === '' ? null : Number(quote.page);
      if (!text || (page !== null && (!Number.isSafeInteger(page) || page < 1 || page > 100000))) throw new Error('Alıntının metnini ve geçerli sayfa numarasını gir.');
      return {text, page};
    });
    if (quotes.length) result.quotes = quotes;
  }
  return result;
}
export function parseQuotes(value) {
  return value.split('\n').map(line => line.trim()).filter(Boolean).map(line => {
    const match = line.match(/^(\d+)\s*\|\s*(.*)$/);
    return match ? {page: Number(match[1]), text: match[2]} : {page: null, text: line};
  });
}
export const formatQuotes = quotes => (quotes ?? []).map(q => (q.page == null ? '' : q.page + ' | ') + q.text.replace(/\n/g, ' ')).join('\n');
export const classificationText = book => [book.genre, book.language, ...(book.tags ?? [])].filter(Boolean).join(' ');
