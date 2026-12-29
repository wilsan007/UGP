import { controler, TAILLE_MAX } from "./controle";

const octets = (...valeurs: number[]) => new Uint8Array(valeurs);
const fichier = (contenu: Uint8Array<ArrayBuffer> | string, nom: string, type?: string) =>
  new File([contenu], nom, type ? { type } : undefined);

const PDF = octets(0x25, 0x50, 0x44, 0x46, 0x2d, 0x31);
const PNG = octets(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
const JPEG = octets(0xff, 0xd8, 0xff, 0xe0);
const ZIP = octets(0x50, 0x4b, 0x03, 0x04, 0x14, 0x00);

describe("le contrôle d'un fichier joint avant l'envoi", () => {
  it("refuse un fichier vide", async () => {
    expect(await controler(fichier("", "vide.pdf", "application/pdf"))).toBe("vide");
  });

  it("refuse au-delà de 10 Mo", async () => {
    const gros = fichier("x", "gros.pdf", "application/pdf");
    Object.defineProperty(gros, "size", { value: TAILLE_MAX + 1 });
    expect(await controler(gros)).toBe("trop_gros");
  });

  it("refuse un type absent de la liste", async () => {
    expect(await controler(fichier("bonjour", "note.txt", "text/plain"))).toBe("type");
  });

  it("accepte un PDF, un JPEG, un PNG, un XLSX et un DOCX dont les octets sont les leurs", async () => {
    expect(await controler(fichier(PDF, "acte.pdf", "application/pdf"))).toBeNull();
    expect(await controler(fichier(JPEG, "photo.jpg", "image/jpeg"))).toBeNull();
    expect(await controler(fichier(PNG, "plan.png", "image/png"))).toBeNull();
    expect(
      await controler(fichier(ZIP, "suivi.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")),
    ).toBeNull();
    expect(
      await controler(fichier(ZIP, "lettre.docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document")),
    ).toBeNull();
  });

  it("refuse un fichier dont le contenu n'est pas celui de son type", async () => {
    expect(await controler(fichier(PNG, "faux.pdf", "application/pdf"))).toBe("contenu");
    expect(await controler(fichier(PDF, "faux.pdf", "application/pdf"))).toBeNull();
    expect(await controler(fichier(PDF, "faux.png", "image/png"))).toBe("contenu");
  });

  it("lit le type sur l'extension quand le navigateur n'en donne pas", async () => {
    expect(await controler(fichier(PDF, "acte.pdf"))).toBeNull();
    expect(await controler(fichier(ZIP, "suivi.xlsx"))).toBeNull();
    expect(await controler(fichier(PDF, "acte.docx"))).toBe("contenu");
    expect(await controler(fichier(PDF, "sans-extension"))).toBe("type");
  });
});

describe("le contrôle d'un tableur d'import", () => {
  const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

  it("accepte un XLSX et un CSV, refuse le reste", async () => {
    expect(await controler(fichier(ZIP, "liste.xlsx", XLSX), "tableur")).toBeNull();
    expect(await controler(fichier("Code;Nom\nBM;Banque", "liste.csv", "text/csv"), "tableur")).toBeNull();
    expect(await controler(fichier(PDF, "liste.pdf", "application/pdf"), "tableur")).toBe("type");
    expect(await controler(fichier(PDF, "liste.xlsx", XLSX), "tableur")).toBe("contenu");
    expect(await controler(fichier("", "liste.csv", "text/csv"), "tableur")).toBe("vide");
  });

  it("reconnaît le CSV sur son extension quand le navigateur ne donne pas de type", async () => {
    expect(await controler(fichier("a;b", "liste.csv"), "tableur")).toBeNull();
  });
});
