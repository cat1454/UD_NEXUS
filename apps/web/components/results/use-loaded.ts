"use client";
import { useEffect, useState, type Dispatch, type SetStateAction } from "react";

export interface Loaded<T> {
  readonly data: T | null;
  readonly setData: Dispatch<SetStateAction<T | null>>;
  readonly hasFailed: boolean;
  readonly retry: () => void;
}

/** Tải một lần theo vòng, bỏ kết quả về muộn. `load` phải là hàm cố định ở ngoài component. */
export function useLoaded<T>(load: (roundId: string) => Promise<T>, roundId: string): Loaded<T> {
  const [data, setData] = useState<T | null>(null);
  const [hasFailed, setHasFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let isCurrent = true;
    load(roundId).then(
      (loaded) => {
        if (isCurrent) setData(loaded);
      },
      () => {
        if (isCurrent) setHasFailed(true);
      },
    );
    return () => {
      isCurrent = false;
    };
  }, [load, roundId, attempt]);

  return {
    data,
    setData,
    hasFailed,
    retry: () => {
      setHasFailed(false);
      setAttempt((value) => value + 1);
    },
  };
}
