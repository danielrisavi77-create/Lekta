export function coverageNote(checks: { status:string; max:number }[] | undefined) {
  if (!checks?.length) return '';
  const count = (status:string) => checks.filter(c=>c.status===status).length;
  const scored = checks.filter(c=>c.max>0).length;
  return `Bodovane provjere (${scored}), informativne (${count('informational')}) i neizmjerene (${count('unmeasurable')}). ` +
    (count('unmeasurable') ? 'Neizmjerene stavke provjeri ručno. ' : '');
}
