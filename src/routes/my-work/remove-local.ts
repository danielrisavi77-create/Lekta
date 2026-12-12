import type { LocalDocumentSessionStore } from '../../session/local-document-session';
import type { LocalWorkItem } from './view-model';

/** Kopija, sažetak i revizije pripadaju jednoj sesiji. Izvornu datoteku ne diramo. */
export async function removeLocalCopy(
  item: Pick<LocalWorkItem, 'name' | 'id'>,
  confirm: (message: string) => boolean,
  store: Pick<LocalDocumentSessionStore, 'delete'>,
): Promise<boolean> {
  const message = `Obrisati lokalnu kopiju rada „${item.name}” i njezine spremljene verzije? Izvorna datoteka ostaje na uređaju.`;
  if (!confirm(message)) return false;
  await store.delete(item.id);
  return true;
}
