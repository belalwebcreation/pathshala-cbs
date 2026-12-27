export function cn(...classes) {
  return classes.filter(Boolean).join(' ');
}

export function formatRelativeDate(dateInput, lang = 'bn') {
  if (!dateInput) return '';
  const date = new Date(dateInput);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(lang === 'bn' ? 'bn-BD' : 'en-US', {
    dateStyle: 'medium',
  }).format(date);
}
