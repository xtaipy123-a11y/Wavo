import { useEffect, useState } from "react";
import { isRecapAdmin, isRecapAdminUser } from "./recapConfig";
import { useAuthStore } from "@/features/auth/store/authStore";

export function useRecapAdmin(): { admin: boolean; loading: boolean } {
  const user = useAuthStore((state) => state.user);
  const [admin, setAdmin] = useState(() => isRecapAdminUser(user));
  const [loading, setLoading] = useState(!isRecapAdminUser(user));

  useEffect(() => {
    let alive = true;
    const immediate = isRecapAdminUser(user);
    if (immediate) {
      setAdmin(true);
      setLoading(false);
      return () => {
        alive = false;
      };
    }
    setLoading(true);
    void isRecapAdmin()
      .then((allowed) => {
        if (alive) setAdmin(allowed);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [user]);

  return { admin, loading };
}
