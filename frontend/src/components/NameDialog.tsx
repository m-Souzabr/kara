import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { t } from '@/i18n/pt-BR'

export function NameDialog({ open, title, initial = '', onClose, onSubmit }: { open: boolean; title: string; initial?: string; onClose: () => void; onSubmit: (name: string) => Promise<void> | void }) {
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent>{open && <Form title={title} initial={initial} onSubmit={onSubmit} onClose={onClose} />}</DialogContent>
    </Dialog>
  )
}

function Form({ title, initial, onSubmit, onClose }: { title: string; initial: string; onSubmit: (n: string) => Promise<void> | void; onClose: () => void }) {
  const [name, setName] = useState(initial)
  const [busy, setBusy] = useState(false)
  async function submit() {
    setBusy(true)
    try {
      await onSubmit(name.trim())
      onClose()
    } finally {
      setBusy(false)
    }
  }
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (name.trim()) void submit() }} className="space-y-4">
      <DialogHeader><DialogTitle>{title}</DialogTitle></DialogHeader>
      <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} aria-label={t.playlists.nameLabel} placeholder={t.playlists.nameLabel} />
      <DialogFooter><Button type="submit" disabled={busy || !name.trim()}>{t.common.save}</Button></DialogFooter>
    </form>
  )
}
