import type { PlayerTrack } from '@/lib/player/player-context'
import type { TReplay } from '@/types/strapi'

/** Build a player track from a replay (played through SoundCloud). */
export function replayToTrack(replay: TReplay): PlayerTrack | null {
  if (!replay.soundcloudUrl) return null
  return {
    id: `replay:${replay.documentId}`,
    kind: 'replay',
    title: replay.title,
    subtitle: replay.show?.title ?? 'Replay',
    src: replay.soundcloudUrl,
    artworkUrl: replay.cover?.url ?? null,
    href: `/replays/${replay.slug}`,
  }
}
