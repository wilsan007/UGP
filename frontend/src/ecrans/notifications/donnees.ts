import { useQuery } from "@tanstack/react-query";

import { appeler } from "../../shared/api/client";

/** Ce que rend `GET /api/notifications` : les 50 plus récentes, et le nombre de non lues. */
export interface Notification {
  id: string;
  message: string;
  lien: string;
  cree_le: string;
  lu_le: string | null;
}
export interface Notifications {
  lignes: Notification[];
  non_lues: number;
}

export const useNotifications = () =>
  useQuery({
    queryKey: ["liste", "/notifications"],
    queryFn: ({ signal }) => appeler<Notifications>("/notifications", { signal }),
  });
