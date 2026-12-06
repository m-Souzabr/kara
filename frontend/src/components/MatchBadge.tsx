import type { Match } from '@/api/songs'
import { Badge } from '@/components/ui/badge'
import { t } from '@/i18n/pt-BR'

/** Voice-compatibility badge; renders nothing when there is no verdict to show. */
export function MatchBadge({ match }: { match: Match | null }) {
  if (!match || match.verdict === 'unknown') return null
  if (match.verdict === 'ok') return <Badge className="bg-success text-black">{t.match.ok}</Badge>
  if (match.verdict === 'shift') return <Badge className="bg-warning text-black">{t.match.shift(match.suggested_shift ?? 0)}</Badge>
  return <Badge className="bg-danger text-white">{t.match.out}</Badge>
}
