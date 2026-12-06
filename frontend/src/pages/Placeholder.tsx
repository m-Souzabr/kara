export function Placeholder({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-bold">{title}</h1>
      {children}
    </section>
  )
}
