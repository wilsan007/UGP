"""Fichiers joints : type lu dans les octets, nom sur disque = UUID, dossier privé (plan, §8.3).

Ordre imposé : écrire le fichier, puis la ligne en base ; si la transaction échoue, effacer le fichier.
Le nom d'origine ne sert qu'à l'affichage : il ne touche jamais le système de fichiers.
"""
import hashlib
import io
import os
import shutil
import subprocess
import zipfile
from pathlib import Path

from django.conf import settings

TAILLE_MAX = 10 * 1024 * 1024
PDF = "application/pdf"
JPEG = "image/jpeg"
PNG = "image/png"
XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
MIMES = (PDF, JPEG, PNG, XLSX, DOCX)


class Refus(Exception):
    """Refus d'un fichier ; `code` est traduit par messages.py."""

    def __init__(self, code):
        super().__init__(code)
        self.code = code


def type_du_contenu(contenu):
    """Le type vient des premiers octets, jamais du nom ni de l'en-tête envoyé au serveur."""
    if contenu[:5] == b"%PDF-":
        return PDF
    if contenu[:3] == b"\xff\xd8\xff":
        return JPEG
    if contenu[:8] == b"\x89PNG\r\n\x1a\n":
        return PNG
    if contenu[:4] == b"PK\x03\x04":
        try:
            with zipfile.ZipFile(io.BytesIO(contenu)) as archive:
                noms = archive.namelist()
        except zipfile.BadZipFile:
            return None
        if any(nom.startswith("xl/") for nom in noms):
            return XLSX
        if any(nom.startswith("word/") for nom in noms):
            return DOCX
    return None


def nom_affiche(nom):
    """Nom d'affichage : sans chemin, sans caractère de contrôle, sans point initial."""
    propre = Path(str(nom).replace("\\", "/")).name
    propre = "".join(c for c in propre if c.isprintable()).strip().strip(".")
    return propre[:200] or "document"


def analyser(contenu):
    """ClamAV avant enregistrement en production ; en développement, l'analyse est sautée."""
    if not settings.ANTIVIRUS:
        return
    executable = shutil.which("clamscan")
    if executable is None:
        raise Refus("ANTIVIRUS_INDISPONIBLE")
    try:
        resultat = subprocess.run([executable, "--no-summary", "-"], input=contenu,  # noqa: S603
                                  capture_output=True, timeout=60, check=False)
    except (OSError, subprocess.SubprocessError) as erreur:
        raise Refus("ANTIVIRUS_INDISPONIBLE") from erreur
    if resultat.returncode == 1:
        raise Refus("FICHIER_INFECTE")
    if resultat.returncode != 0:
        raise Refus("ANTIVIRUS_INDISPONIBLE")


def chemin(document_id):
    return Path(settings.DOSSIER_FICHIERS) / str(document_id)


def ecrire(document_id, contenu):
    """Écrit le fichier sous son UUID dans un dossier privé (0700), puis le met en place d'un coup."""
    dossier = Path(settings.DOSSIER_FICHIERS)
    dossier.mkdir(parents=True, exist_ok=True)
    os.chmod(dossier, 0o700)
    temporaire = dossier / f"{document_id}.tmp"
    temporaire.write_bytes(contenu)
    os.replace(temporaire, chemin(document_id))
    return chemin(document_id)


def effacer(document_id):
    chemin(document_id).unlink(missing_ok=True)


def empreinte(contenu):
    return hashlib.sha256(contenu).hexdigest()
