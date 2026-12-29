/** jsdom ne sait pas enregistrer un fichier : on note ce que l'écran remet au navigateur. */
export function capterTelechargements(): string[] {
  const noms: string[] = [];
  URL.createObjectURL = vi.fn(() => "blob:x");
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    noms.push(this.download);
  });
  return noms;
}
