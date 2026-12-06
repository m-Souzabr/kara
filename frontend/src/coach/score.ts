/** Colour of a 0-100 score (green good, amber close, red far). */
export const scoreColor = (s: number | null) => (s === null ? 'text-muted-foreground' : s >= 85 ? 'text-success' : s >= 65 ? 'text-warning' : 'text-danger')
export const scoreBg = (s: number | null) => (s === null ? 'bg-muted' : s >= 85 ? 'bg-success' : s >= 65 ? 'bg-warning' : 'bg-danger')
