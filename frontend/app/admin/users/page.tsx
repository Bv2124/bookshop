"use client";

import { useCallback, useEffect, useState, useRef } from "react";
import { deleteAdminUser, listAdminUsers, updateAdminUser } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { toast } from "@/lib/toast";
import type { AdminUser } from "@/lib/types";
import Pagination from "@/components/Pagination";
import { PageHeader } from "@/components/PageKit";
import { AccountStatusBadge, RoleBadge } from "@/components/publisher/StatusBadge";
import {
  CardFooter,
  FilterPills,
  orderingParam,
  RowActions,
  rowBtn,
  rowBtnDanger,
  SearchInput,
  SortHeader,
  TableShell,
  type SortState,
} from "@/components/admin/TableKit";
import { Alert, Badge, card } from "@/components/ui";

type Role = "" | "staff" | "member";
const ROLES: { value: Role; label: string }[] = [
  { value: "", label: "All roles" },
  { value: "staff", label: "Admins" },
  { value: "member", label: "Members" },
];
type Access = "" | "active" | "disabled";
const ACCESS: { value: Access; label: string }[] = [
  { value: "", label: "Any status" },
  { value: "active", label: "Active" },
  { value: "disabled", label: "Disabled" },
];

function fmtDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

type Patch = Partial<Pick<AdminUser, "is_staff" | "is_active">>;

/** What a change does, for the confirm dialog and the toast. */
function describe(u: AdminUser, data: Patch): { ask: string; done: string } {
  if (data.is_staff === true)
    return {
      ask: `Make “${u.username}” an admin?\n\nThey will be able to edit the catalogue, review publishers and see every user.`,
      done: `${u.username} is now an admin.`,
    };
  if (data.is_staff === false)
    return { ask: `Remove admin access from “${u.username}”?`, done: `${u.username} is no longer an admin.` };
  if (data.is_active === false)
    return {
      ask: `Disable “${u.username}”?\n\nThey are signed out and can't log in until you enable the account again. Their purchases are kept.`,
      done: `${u.username} is disabled.`,
    };
  return { ask: `Enable “${u.username}” again?`, done: `${u.username} can log in again.` };
}

export default function AdminUsersPage() {
  const { user: me } = useAuth();
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [count, setCount] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<SortState>({ field: "date_joined", dir: "desc" });
  const [role, setRole] = useState<Role>("");
  const [access, setAccess] = useState<Access>("");
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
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
    listAdminUsers({
      page,
      search,
      ordering: orderingParam(sort),
      is_staff: role ? role === "staff" : undefined,
      is_active: access ? access === "active" : undefined,
    })
      .then((res) => {
        if (request !== latestRequest.current) return; // a newer search is in flight
        setUsers(res.results);
        setCount(res.count);
        setError(null);
        setLoaded(true);
      })
      .catch(() => {
        if (request === latestRequest.current) setError("Couldn't load users.");
      })
      .finally(() => {
        if (request === latestRequest.current) setLoading(false);
      });
  }, [page, search, sort, role, access]);

  useEffect(() => {
    const t = setTimeout(load, search ? 300 : 0);
    return () => clearTimeout(t);
  }, [load, search]);

  /** Role / access changes: confirm first, then a toast with Undo (the inverse PATCH). */
  async function patch(u: AdminUser, data: Patch, opts: { confirm?: boolean; undo?: boolean } = {}) {
    const { ask, done } = describe(u, data);
    if (opts.confirm !== false && !window.confirm(ask)) return;
    setBusyId(u.id);
    setError(null);
    try {
      const updated = await updateAdminUser(u.id, data);
      setUsers((prev) => prev.map((x) => (x.id === u.id ? updated : x)));
      if (opts.undo !== false) {
        const inverse: Patch = {};
        if (data.is_staff !== undefined) inverse.is_staff = !data.is_staff;
        if (data.is_active !== undefined) inverse.is_active = !data.is_active;
        toast(done, {
          tone: "success",
          action: { label: "Undo", onClick: () => void patch(updated, inverse, { confirm: false, undo: false }) },
        });
      } else {
        toast("Change undone.");
      }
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
      toast(`${u.username} deleted.`);
      load();
    } catch (e) {
      // 409 → "This user has order history — deactivate the account instead."
      setError(e instanceof Error && e.message ? e.message : "Delete failed.");
    } finally {
      setBusyId(null);
    }
  }

  const onSort = (s: SortState) => {
    setPage(1);
    setSort(s);
  };

  return (
    <div className="space-y-4">
      <PageHeader className="!mb-2" title="Users" subtitle={`${count} registered`} />

      {error && <Alert>{error}</Alert>}

      {/* Search, table and pager share one card. */}
      <div style={{ animationDelay: "60ms" }} className={`${card} anim-fade-up overflow-hidden`}>
        <div className="flex flex-wrap items-center gap-3 border-b border-zinc-100 p-4 dark:border-zinc-800">
          <SearchInput
            label="Search users"
            placeholder="Search by username or email…"
            value={search}
            onChange={(v) => {
              setPage(1);
              setSearch(v);
            }}
          />
          <FilterPills label="Filter by role" options={ROLES} value={role}
            onChange={(v) => { setPage(1); setRole(v); }} />
          <FilterPills label="Filter by account status" options={ACCESS} value={access}
            onChange={(v) => { setPage(1); setAccess(v); }} />
        </div>
        <div className="overflow-x-auto">
          <TableShell
            loading={loading}
            initial={!loaded && loading}
            empty={
              users.length === 0 ? (
                <p className="py-16 text-center text-sm text-zinc-500 dark:text-zinc-400">No users found.</p>
              ) : undefined
            }
          >
            <table className="w-full text-sm">
              <thead className="border-b border-zinc-100 text-left text-xs uppercase tracking-wide text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
                <tr>
                  <SortHeader label="User" field="username" sort={sort} onSort={onSort} />
                  <SortHeader label="Joined" field="date_joined" sort={sort} onSort={onSort} />
                  <SortHeader label="Purchases" field="purchase_count" sort={sort} onSort={onSort} />
                  <th scope="col" className="px-4 py-2 font-medium">Role</th>
                  <th scope="col" className="px-4 py-2 font-medium">Account</th>
                  <th scope="col" className="px-4 py-2 text-right font-medium">Actions</th>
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
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-zinc-200 text-xs font-semibold text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200" aria-hidden>
                            {u.username.slice(0, 2).toUpperCase()}
                          </span>
                          <div className="min-w-0">
                            <p className="truncate font-medium text-zinc-900 dark:text-zinc-100">
                              {u.username}
                              {isMe && <span className="ml-1 text-xs text-zinc-500 dark:text-zinc-400">(you)</span>}
                            </p>
                            <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">
                              {u.email || "—"}
                              {u.email && !u.email_verified && (
                                <span className="ml-1.5 align-middle"><Badge tone="amber">Unverified</Badge></span>
                              )}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-zinc-600 dark:text-zinc-400">{fmtDate(u.date_joined)}</td>
                      <td className="px-4 py-3 tabular-nums text-zinc-700 dark:text-zinc-300">{u.purchase_count}</td>
                      <td className="px-4 py-3"><RoleBadge superuser={u.is_superuser} staff={u.is_staff} /></td>
                      <td className="px-4 py-3"><AccountStatusBadge active={u.is_active} /></td>
                      <td className="px-4 py-3">
                        {/* Only superusers may change accounts — plain staff get a
                            read-only view (the API enforces this either way). */}
                        {canManage && !isMe ? (
                          <RowActions
                            danger={
                              !u.is_superuser && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => remove(u)}
                                  title={u.purchase_count > 0 ? "Has order history — disable instead" : undefined}
                                  aria-label={`Delete ${u.username}`}
                                  className={rowBtnDanger}
                                >
                                  Delete
                                </button>
                              )
                            }
                          >
                            {!u.is_superuser && (
                              <button type="button" disabled={busy} className={rowBtn}
                                onClick={() => patch(u, { is_staff: !u.is_staff })}>
                                {u.is_staff ? "Revoke admin" : "Make admin"}
                              </button>
                            )}
                            <button type="button" disabled={busy} className={rowBtn}
                              onClick={() => patch(u, { is_active: !u.is_active })}>
                              {u.is_active ? "Disable" : "Enable"}
                            </button>
                          </RowActions>
                        ) : (
                          <div className="text-right text-xs text-zinc-500 dark:text-zinc-400">
                            {isMe ? "That's you" : "View only"}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </TableShell>
        </div>
        <CardFooter>
          <Pagination count={count} page={page} onPageChange={setPage} />
        </CardFooter>
      </div>
    </div>
  );
}
