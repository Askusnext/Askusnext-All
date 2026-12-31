'use client';
import { type FormEvent, useState } from 'react';
import { useGet, useSave, useShop } from '@/lib/shop';
import type { Permission, Role } from '@/lib/types';
import { Button, Check, Dialog, Field, Input, Load, Select } from '@/lib/ui';

interface Member { id: string; name: string; mobile: string; role: Role; roleId: string | null; roleName: string | null; joined: boolean }
interface Roles { roles: { id: string; name: string; permissions: Permission[]; memberCount: number }[]; permissions: { key: Permission; label: string }[] }
const ROLE: Record<Role, string> = { OWNER: 'Owner', MANAGER: 'Manager', STAFF: 'Staff' };
/** One list offers the two built-in roles and the owner's own. An own role has the owner's list of what it may do. */
const pickOf = (value: string) => (value === 'MANAGER' || value === 'STAFF' ? { role: value, roleId: null } : { role: 'STAFF', roleId: value });
const Options = ({ roles }: { roles?: Roles }) => <><option value="MANAGER">Manager</option><option value="STAFF">Staff</option>{roles?.roles.map((r) => <option translate="no" key={r.id} value={r.id}>{r.name}</option>)}</>;

export function Team() {
  const { can } = useShop();
  const q = useGet<Member[]>('/team');
  const roles = useGet<Roles>('/roles');
  const [open, setOpen] = useState<'member' | 'role' | string | null>(null);
  const change = useSave<{ id: string; value: string }>((v, call) => call('PATCH', `/team/${v.id}`, pickOf(v.value)), { say: 'Role changed' });
  const remove = useSave<string>((id, call) => call('DELETE', `/team/${id}`), { say: 'Removed from the team' });
  const drop = useSave<string>((id, call) => call('DELETE', `/roles/${id}`), { say: 'Role deleted' });
  const name = (key: string) => roles.data?.permissions.find((p) => p.key === key)?.label;
  return <><section><Load q={q}><ul className="mb-5 border-b border-line">{q.data?.map((m) => <li key={m.id} className="flex flex-wrap items-center gap-3 border-t border-line py-3"><span className="min-w-40 flex-1"><b translate="no" className="block font-semibold">{m.name}</b><span className="text-sm text-muted">{m.mobile}{!m.joined && ', has not logged in yet'}</span></span>{m.role === 'OWNER' || !can('owner') ? <span>{m.roleName ?? ROLE[m.role]}</span> : <><Select aria-label={`Role of ${m.name}`} value={m.roleId ?? m.role} disabled={change.isPending} onChange={(e) => change.mutate({ id: m.id, value: e.target.value })} className="!w-40"><Options roles={roles.data} /></Select><Button tone="danger" disabled={remove.isPending} onClick={() => remove.mutate(m.id)}>Remove</Button></>}</li>)}</ul></Load>
    {can('owner') ? <Button onClick={() => setOpen('member')}>Add team member</Button> : <p className="text-muted">Only the owner can change the team.</p>}</section>
    <section className="mt-10"><h2 className="text-lg font-semibold">What each role can do</h2><p className="mb-3 text-muted">Everyone can see customers and items. The roles decide the rest.</p>
      <dl className="border-b border-line"><div className="border-t border-line py-3"><dt className="font-medium">Manager</dt><dd className="text-muted">Everything except changing the team, the plan and deleting the shop.</dd></div><div className="border-t border-line py-3"><dt className="font-medium">Staff</dt><dd className="text-muted">Can add customers, khata entries and bills. Has to ask before changing or cancelling a bill. Cannot see the cashbook, reports and salaries.</dd></div>
        {roles.data?.roles.map((r) => <div key={r.id} className="flex flex-wrap items-start justify-between gap-3 border-t border-line py-3"><div className="min-w-0 flex-1 basis-64"><dt translate="no" className="font-medium">{r.name}</dt><dd className="text-muted">{r.permissions.length ? r.permissions.map(name).filter(Boolean).join(', ') : 'Can only look'}</dd></div>{can('owner') && <dd className="flex gap-1"><Button small tone="plain" onClick={() => setOpen(r.id)}>Change</Button><Button small tone="quiet" className="!text-gave" disabled={drop.isPending} onClick={() => drop.mutate(r.id)}>Delete</Button></dd>}</div>)}</dl>
      {can('owner') && <Button tone="plain" className="mt-4" disabled={!roles.data} onClick={() => setOpen('role')}>Make your own role</Button>}</section>
    {open === 'member' ? <Dialog title="Add team member" onClose={() => setOpen(null)}><MemberForm roles={roles.data} done={() => setOpen(null)} /></Dialog>
      : open && roles.data && <Dialog title={open === 'role' ? 'New role' : 'Change role'} onClose={() => setOpen(null)}><RoleForm all={roles.data} role={roles.data.roles.find((r) => r.id === open)} done={() => setOpen(null)} /></Dialog>}</>;
}
function MemberForm({ roles, done }: { roles?: Roles; done: () => void }) {
  const [v, setV] = useState({ name: '', mobile: '' }); const [as, setAs] = useState('STAFF');
  const save = useSave<void>((_, call) => call('POST', '/team', { ...v, ...pickOf(as) }), { say: 'Added to the team', then: done });
  return <form className="space-y-4" onSubmit={(e: FormEvent) => { e.preventDefault(); save.mutate(); }}><Field label="Name"><Input required autoFocus maxLength={120} value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></Field><Field label="Mobile number" hint="They log in with this number and see this shop"><Input required type="tel" value={v.mobile} onChange={(e) => setV({ ...v, mobile: e.target.value })} /></Field><Field label="Role"><Select value={as} onChange={(e) => setAs(e.target.value)}><Options roles={roles} /></Select></Field><Button type="submit" className="w-full" busy={save.isPending}>Add team member</Button></form>;
}
function RoleForm({ all, role, done }: { all: Roles; role?: Roles['roles'][number]; done: () => void }) {
  const [name, setName] = useState(role?.name ?? '');
  const [on, setOn] = useState<Permission[]>(role?.permissions ?? ['entries', 'bills']);
  const save = useSave<void>((_, call) => call(role ? 'PUT' : 'POST', `/roles${role ? `/${role.id}` : ''}`, { name, permissions: on }), { say: 'Role saved', then: done });
  return <form className="space-y-4" onSubmit={(e: FormEvent) => { e.preventDefault(); save.mutate(); }}><Field label="Name"><Input required autoFocus={!role} maxLength={40} placeholder="Cashier" value={name} onChange={(e) => setName(e.target.value)} /></Field>
    <fieldset className="space-y-3"><legend className="mb-2 text-[15px] font-medium">This role can</legend>{all.permissions.map((p) => <Check key={p.key} label={p.label} checked={on.includes(p.key)} onChange={(e) => setOn(e.target.checked ? [...on, p.key] : on.filter((x) => x !== p.key))} />)}</fieldset>
    {!!role?.memberCount && <p className="text-[15px] text-muted">{role.memberCount} {role.memberCount === 1 ? 'person has' : 'people have'} this role. The change works for them right away.</p>}<Button type="submit" className="w-full" busy={save.isPending}>Save role</Button></form>;
}
