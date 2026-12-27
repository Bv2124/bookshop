"use client";

import { useCallback, useEffect, useState, useRef } from "react";
import { deleteAdminUser, listAdminUsers, updateAdminUser } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { AdminUser } from "@/lib/types";
import Pagination from "@/components/Pagination";
import { PageHeader } from "@/components/PageKit";
import { Alert, Badge, card, input, PageLoader } from "@/components/ui";

function fmtDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export default function AdminUsersPage() {
  const { user: me } = useAuth();
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [count, setCount] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  // Promoting/disabling/deleting accounts is superuser-only (audit M7); plain
  // staff can still search the list. The API enforces it regardless — this just
  // avoids showing buttons that would 403.
  const canManage = Boolean(me?.is_superuser);

  const latestRequest = useRef(0);

  const load = useCallback(() => {
    const request = ++latestRequest.current;
    setLoading(true);
    listAdminUsers({ page, search })
      .then((res) => {
        if (request !== latestRequest.current) return; // a newer search is in flight
        setUsers(res.results);
        setCount(res.count);
        setError(null);
      })
      .catch(() => {
        if (request === latestRequest.current) setError("Couldn't load users.");
      })
      .finally(() => {
        if (request === latestRequest.current) setLoading(false);
      });
  }, [page, search]);

  useEffect(() => {
    const t = setTimeout(load, search ? 300 : 0);
    return () => clearTimeout(t);
  }, [load, search]);

  async function patch(u: AdminUser, data: Partial<AdminUser>) {
    setBusyId(u.id);
    setError(null);
    try {
      const updated = await updateAdminUser(u.id, data);
      setUsers((prev) => prev.map((x) => (x.id === u.id ? updated : x)));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Update failed.");
    } finally {
      setBusyId(null);
    }
  }

  async function remove(u: AdminUser) {
    if (
      !window.confirm(
        `Delete user “${u.username}”? This can't be undone.\n\n` +
          "Deactivate instead (the Disable action) if they have bought anything — " +
          "accounts with order history can't be deleted."
      )
    )
      return;
    setBusyId(u.id);
    setError(null);
    try {
      await deleteAdminUser(u.id);
      load();
    } catch (e) {
      // 409 → "This user has order history — deactivate the account instead."
      setError(e instanceof Error && e.message ? e.message : "Delete failed.");
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader className="!mb-2" title="Users" subtitle={`${count} registered`} />

      {error && <Alert>{error}</Alert>}

      {/* Search bar and table share one card. */}
      <div
        style={{ animationDelay: "60ms" }}
        className={`${card} anim-fade-up overflow-hidden transition-shadow duration-300 hover:shadow-md`}
      >
        <div className="border-b border-zinc-100 p-4 dark:border-zinc-800">
          <input
            className={`${input} max-w-sm`}
            placeholder="Search by username or email…"
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
          />
        </div>
        <div className="overflow-x-auto">
        {loading ? (
          <PageLoader />
        ) : users.length === 0 ? (
          <p className="py-16 text-center text-sm text-zinc-500 dark:text-zinc-400">No users found.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="border-b border-zinc-100 dark:border-zinc-800 text-left text-xs uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
              <tr>
                <th className="px-4 py-3 font-medium">User</th>
                <th className="px-4 py-3 font-medium">Joined</th>
                <th className="px-4 py-3 font-medium">Books</th>
                <th className="px-4 py-3 font-medium">Role</th>
                <th className="px-4 py-3 font-medium">Active</th>
                <th className="px-4 py-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {users.map((u) => {
                const isMe = me?.id === u.id;
                const busy = busyId === u.id;
                return (
                  <tr key={u.id} className="transition-colors hover:bg-zinc-50 dark:hover:bg-zinc-800/40">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-zinc-900 text-xs font-semibold text-white dark:bg-zinc-100 dark:text-zinc-900" aria-hidden>
                          {u.username.slice(0, 2).toUpperCase()}
                        </span>
                        <div className="min-w-0">
                          <p className="truncate font-medium text-zinc-900 dark:text-zinc-100">
                            {u.username}
                            {isMe && <span className="ml-1 text-xs text-zinc-500 dark:text-zinc-400">(you)</span>}
                          </p>
                          <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">{u.email || "—"}</p>
                          {u.email && (
                            <span className="mt-0.5 inline-block">
                              <Badge tone={u.email_verified ? "green" : "zinc"}>
                                {u.email_verified ? "Email verified" : "Unverified"}
                              </Badge>
                            </span>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-zinc-600 dark:text-zinc-400">{fmtDate(u.date_joined)}</td>
                    <td className="px-4 py-3 text-zinc-700 dark:text-zinc-300">{u.purchase_count}</td>
                    <td className="px-4 py-3">
                      {u.is_superuser ? (
                        <Badge tone="green">Superuser</Badge>
                      ) : u.is_staff ? (
                        <Badge tone="green">Admin</Badge>
                      ) : (
                        <Badge tone="zinc">Member</Badge>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {u.is_active ? (
                        <Badge tone="green">Active</Badge>
                      ) : (
                        <Badge tone="red">Disabled</Badge>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {/* Only superusers may change accounts — plain staff get a
                          read-only view (the API enforces this either way). */}
                      {canManage ? (
                        <div className="flex items-center justify-end gap-2 text-xs">
                          <button
                            type="button"
                            disabled={busy || isMe || u.is_superuser}
                            onClick={() => patch(u, { is_staff: !u.is_staff })}
                            className="font-medium text-zinc-700 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-zinc-100 disabled:opacity-40"
                            title={isMe ? "You can't change your own role" : ""}
                          >
                            {u.is_staff ? "Revoke admin" : "Make admin"}
                          </button>
                          <span className="text-zinc-300">·</span>
                          <button
                            type="button"
                            disabled={busy || isMe}
                            onClick={() => patch(u, { is_active: !u.is_active })}
                            className="font-medium text-zinc-700 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-zinc-100 disabled:opacity-40"
                          >
                            {u.is_active ? "Disable" : "Enable"}
                          </button>
                          <span className="text-zinc-300">·</span>
                          <button
                            type="button"
                            disabled={busy || isMe || u.is_superuser}
                            onClick={() => remove(u)}
                            title={u.purchase_count > 0 ? "Has order history — disable instead" : undefined}
                            className="font-medium text-red-600 hover:text-red-500 disabled:opacity-40"
                          >
                            Delete
                          </button>
                        </div>
                      ) : (
                        <div className="text-right text-xs text-zinc-500 dark:text-zinc-400">View only</div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        </div>
      </div>

      <Pagination count={count} page={page} onPageChange={setPage} />
    </div>
  );
}
