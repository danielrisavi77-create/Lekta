/**
 * TRAJNA PORUKA KAD ANALIZA PADNE.
 *
 * Do sada je neuspjela analiza (npr. oštećen .docx koji je prošao prijem) ostavljala samo toast od
 * oko 3 s i vraćala korisnika na ekran bez objašnjenja. Poruka sada stoji u `#dropError` (isti
 * `role="alert"` okvir kao i odbijanje pri prijemu) dok korisnik ne odabere drugu datoteku, uz gumb
 * "Učitaj drugu datoteku". Gumb koristi postojeći `#removeFile` (jedini put kojim se odabir čisti)
 * pa se ne uvodi drugi način brisanja datoteke.
 */

export const GUMB_DRUGA_DATOTEKA = 'Učitaj drugu datoteku';

export function showAnalysisFailure(message: string, doc: Document = document): void {
  const okvir = doc.getElementById('dropError');
  if (!okvir) return;
  okvir.textContent = '';
  const tekst = doc.createElement('span');
  tekst.textContent = message;
  const gumb = doc.createElement('button');
  gumb.type = 'button';
  gumb.className = 'btn btn-secondary btn-sm';
  gumb.dataset.analysisFailureRetry = '';
  gumb.style.marginLeft = '10px';
  gumb.textContent = GUMB_DRUGA_DATOTEKA;
  gumb.addEventListener('click', () => {
    doc.getElementById('removeFile')?.click();
    doc.getElementById('fileInput')?.click();
  });
  okvir.append(tekst, gumb);
  okvir.classList.remove('hidden');
  doc.getElementById('dropzone')?.classList.add('has-error');
}
