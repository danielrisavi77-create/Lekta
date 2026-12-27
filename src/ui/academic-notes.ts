import { escapeHtml } from '../utils/helpers';

export function academicNotesHtml(result: {
  details?: { academicContext?: { notes?: string[] } };
  checks?: { id?: string; status?: string }[];
}) {
  const values = result?.details?.academicContext?.notes;
  const notes = Array.isArray(values) ? values.filter(value => typeof value === 'string') : [];
  if (result?.checks?.some(c => c.id === 'citation.style-automation' && c.status === 'unmeasurable'))
    notes.push('Za odabrani stil dodatno ručno provjeri citatnice i literaturu.');
  return notes.map(note => '<p>' + escapeHtml(note) + '</p>').join('');
}
