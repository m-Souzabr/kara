import { Trash2, Users } from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { t } from '@/i18n/pt-BR'
import { useActiveProfile, useProfiles } from '@/store/profile'

const PALETTE = ['#8b5cf6', '#ec4899', '#f59e0b', '#22c55e', '#06b6d4', '#ef4444']

export function Avatar({ name, color, className = 'size-7' }: { name: string; color: string; className?: string }) {
  return (
    <span aria-hidden className={`inline-grid shrink-0 place-items-center rounded-full text-xs font-bold text-black ${className}`} style={{ background: color }}>
      {name.trim().charAt(0).toUpperCase() || '?'}
    </span>
  )
}

/** Active-profile picker in the header, plus the dialog to create / rename / recolor / delete profiles. */
export function ProfileSwitcher() {
  const { profiles, select } = useProfiles()
  const active = useActiveProfile()
  const [managing, setManaging] = useState(false)
  if (!active) return null
  return (
    <div className="ml-auto flex items-center gap-2">
      <Avatar name={active.name} color={active.color} />
      <select
        aria-label={t.profiles.active}
        className="h-8 max-w-40 rounded-lg border bg-surface px-2 text-sm"
        value={active.id}
        onChange={(e) => {
          select(Number(e.target.value))
        }}
      >
        {profiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
      <Button size="icon-sm" variant="ghost" aria-label={t.profiles.manage} title={t.profiles.manage} onClick={() => setManaging(true)}><Users /></Button>
      <ManageDialog open={managing} onOpenChange={setManaging} />
    </div>
  )
}

function ManageDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { profiles, create, update, remove, select } = useProfiles()
  const [name, setName] = useState('')

  async function guard(job: () => Promise<unknown>) {
    try {
      await job()
    } catch (e) {
      toast.error((e as Error).message)
    }
  }

  async function add() {
    if (!name.trim()) return
    await guard(async () => {
      const color = PALETTE[profiles.length % PALETTE.length]
      const created = await create(name, color)
      select(created.id)
      setName('')
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t.profiles.manage}</DialogTitle>
          <DialogDescription>{t.profiles.hint}</DialogDescription>
        </DialogHeader>
        <ul className="space-y-2">
          {profiles.map((p) => (
            <li key={p.id} className="flex items-center gap-2">
              <input
                type="color"
                aria-label={t.profiles.color}
                className="size-8 shrink-0 cursor-pointer rounded border bg-transparent p-0"
                value={p.color}
                onChange={(e) => void guard(() => update(p.id, { color: e.target.value }))}
              />
              <Input
                aria-label={t.profiles.name}
                defaultValue={p.name}
                maxLength={40}
                onBlur={(e) => {
                  const value = e.target.value.trim()
                  if (value && value !== p.name) void guard(() => update(p.id, { name: value }))
                  else e.target.value = p.name
                }}
              />
              <Button
                size="icon-sm"
                variant="ghost"
                aria-label={t.profiles.delete}
                title={t.profiles.delete}
                disabled={profiles.length <= 1}
                onClick={() => {
                  if (window.confirm(t.profiles.confirmDelete(p.name))) void guard(() => remove(p.id))
                }}
              >
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            void add()
          }}
        >
          <Input aria-label={t.profiles.newName} placeholder={t.profiles.newName} value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
          <Button type="submit" disabled={!name.trim()}>{t.profiles.add}</Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}
