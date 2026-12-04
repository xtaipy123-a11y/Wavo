import { useEffect, useState } from "react";
import {
  listLocalRecapSnapshots,
  listRecapSnapshots,
  subscribeRecapArchive,
  type RecapSnapshot,
} from "./recapData";

export type UseRecapArchiveResult = {
  snapshots: RecapSnapshot[];
  loading: boolean;
  refresh: () => void;
};

export function useRecapArchive(): UseRecapArchiveResult {
  const [snapshots, setSnapshots] = useState<RecapSnapshot[]>(() =>
    listLocalRecapSnapshots(),
  );
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    void listRecapSnapshots()
      .then((loaded) => {
        if (alive) setSnapshots(loaded);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    const unsubscribe = subscribeRecapArchive(() => {
      setSnapshots(listLocalRecapSnapshots());
      setRevision((value) => value + 1);
    });
    return () => {
      alive = false;
      unsubscribe();
    };
  }, [revision]);

  return {
    snapshots,
    loading,
    refresh: () => setRevision((value) => value + 1),
  };
}
