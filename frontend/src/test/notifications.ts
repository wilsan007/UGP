import type { Notification, Notifications } from "../ecrans/notifications/donnees";

export const NOTIFICATIONS: Notification[] = [
  { id: "n1", message: "La demande D-1 attend votre signature.", lien: "/decaissements?vue=a_signer", cree_le: "2026-12-28T02:00:00Z", lu_le: null },
  { id: "n2", message: "La convention DON-1 finit dans 30 jours.", lien: "/dons", cree_le: "2026-12-01T02:00:00Z", lu_le: "2026-12-02T08:00:00Z" },
];
export const boite = (lignes: Notification[] = NOTIFICATIONS): Notifications => ({ lignes, non_lues: lignes.filter((n) => !n.lu_le).length });
