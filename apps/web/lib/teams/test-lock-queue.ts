import type { IsolatedTestDatabase } from "@ud-nexus/db/testing/factories";

export async function countLockQueue(db: IsolatedTestDatabase, lockKey: string): Promise<number> {
  const rows = await db.prisma.$queryRaw<Array<{ readonly waiters: number }>>`
  WITH target AS (
    SELECT hashtextextended(${lockKey}, 0) AS h
  ), direct_waiters AS (
  SELECT l.pid
  FROM pg_locks l, target t
  WHERE l.locktype = 'advisory'
    AND l.objsubid = 1
    AND l.granted = false
    AND l.classid = ((t.h >> 32) & x'ffffffff'::bigint)::oid
    AND l.objid = (t.h & x'ffffffff'::bigint)::oid
    AND l.database = (SELECT oid FROM pg_database WHERE datname = current_database())
  )
  SELECT COUNT(DISTINCT pid)::int AS waiters FROM (
    SELECT pid FROM direct_waiters
    UNION ALL
    -- A second membership change waits for the competition row held by the first.
    SELECT blocked.pid FROM pg_locks blocked
    JOIN direct_waiters w ON w.pid = ANY(pg_blocking_pids(blocked.pid))
    WHERE NOT blocked.granted AND blocked.locktype = 'transactionid'
  ) AS queue
`;
  return rows[0]?.waiters ?? 0;
}
