import React, { useState } from 'react';
import { ExternalLink, Flag, Globe2, Music2, Play, X } from 'lucide-react';
import { musicPlayer } from '../audio/musicPlayer';
import { SocialMultiplayerApi } from '../hooks/useSocialMultiplayer';

interface SocialToastsProps {
  social: SocialMultiplayerApi;
  onEnterOpenWorld: () => void;
  onEnterDragRace: () => void;
}

/**
 * Non-intrusive real-time notification cards for incoming Song Suggestions,
 * Open World invites, and Drag Race invites.
 * CRITICAL: Never auto-plays or interrupts the receiver's currently playing music.
 */
export const SocialToasts: React.FC<SocialToastsProps> = ({
  social,
  onEnterOpenWorld,
  onEnterDragRace,
}) => {
  const [playFeedback, setPlayFeedback] = useState<string | null>(null);

  const topSong = social.incomingSongSuggestions[0] || null;
  const topWorld = social.incomingWorldInvites[0] || null;
  const topRace = social.incomingInvites[0] || null;

  if (!topSong && !topWorld && !topRace) return null;

  return (
    <div
      className="fixed bottom-4 left-3 z-[65] flex flex-col gap-2 w-[min(320px,calc(100vw-24px))] pointer-events-none"
      aria-live="polite"
    >
      {topSong && (
        <div className="pointer-events-auto rounded-2xl border border-purple-500/45 bg-[#09070f]/95 backdrop-blur-md p-3 shadow-[0_0_24px_rgba(147,51,234,0.28)]">
          <div className="flex items-start gap-2.5">
            {topSong.coverUrl ? (
              <img src={topSong.coverUrl} alt="" className="w-10 h-10 rounded-lg object-cover shrink-0" />
            ) : (
              <div className="w-10 h-10 rounded-lg bg-purple-600/25 border border-purple-500/35 flex items-center justify-center shrink-0">
                <Music2 className="w-4 h-4 text-purple-300" />
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="text-[10px] font-bold uppercase tracking-wider text-purple-300">
                Songvorschlag von @{topSong.fromUsername}
              </div>
              <div className="text-xs font-black text-white truncate">{topSong.trackTitle}</div>
              <div className="text-[11px] text-zinc-400 truncate">{topSong.trackArtist}</div>
              {topSong.message && (
                <p className="mt-1 text-[11px] text-zinc-200 italic line-clamp-2">
                  „{topSong.message}“
                </p>
              )}
              {playFeedback && (
                <p className="mt-1 text-[10px] text-amber-300">{playFeedback}</p>
              )}
            </div>
            <button
              type="button"
              onClick={() => void social.declineSongSuggestion(topSong)}
              className="p-1 text-zinc-500 hover:text-white"
              aria-label="Ablehnen"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="flex items-center gap-1.5 mt-2.5">
            <button
              type="button"
              onClick={async () => {
                setPlayFeedback(null);
                const res = await musicPlayer.playSuggestedTrack(topSong);
                if (res.ok) {
                  await social.acceptSongSuggestion(topSong);
                } else if (res.error) {
                  setPlayFeedback(res.error);
                }
              }}
              className="flex-1 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 text-white text-[11px] font-bold flex items-center justify-center gap-1"
            >
              <Play className="w-3 h-3" />
              Abspielen
            </button>
            {topSong.source === 'spotify' && (
              <a
                href={
                  topSong.trackId
                    ? `https://open.spotify.com/track/${encodeURIComponent(topSong.trackId)}`
                    : `https://open.spotify.com/search/${encodeURIComponent(`${topSong.trackTitle} ${topSong.trackArtist}`.trim())}`
                }
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => void social.acceptSongSuggestion(topSong)}
                className="px-2.5 py-1.5 rounded-lg bg-emerald-600/25 border border-emerald-500/40 text-emerald-200 hover:bg-emerald-600/40 text-[11px] font-bold flex items-center gap-1"
              >
                <ExternalLink className="w-3 h-3" />
                Spotify
              </a>
            )}
            <button
              type="button"
              onClick={() => void social.declineSongSuggestion(topSong)}
              className="px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-zinc-300 text-[11px] font-semibold"
            >
              Ablehnen
            </button>
          </div>
        </div>
      )}

      {topWorld && (
        <div className="pointer-events-auto rounded-2xl border border-cyan-500/45 bg-[#09070f]/95 backdrop-blur-md p-3 shadow-[0_0_24px_rgba(34,211,238,0.2)]">
          <div className="flex items-start gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-cyan-600/25 border border-cyan-500/40 flex items-center justify-center shrink-0">
              <Globe2 className="w-4 h-4 text-cyan-300" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[10px] font-bold uppercase tracking-wider text-cyan-300">
                Open-World-Einladung
              </div>
              <div className="text-xs font-black text-white truncate">
                @{topWorld.fromUsername} · {topWorld.worldName}
              </div>
              <div className="text-[11px] text-zinc-400 truncate">
                Code {topWorld.worldCode} · {topWorld.fromVehicle}
              </div>
            </div>
          </div>
          <div className="flex gap-1.5 mt-2">
            <button
              type="button"
              onClick={async () => {
                const ok = await social.acceptOpenWorldInvite(topWorld);
                if (ok) onEnterOpenWorld();
              }}
              className="flex-1 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-[11px] font-bold"
            >
              Beitreten
            </button>
            <button
              type="button"
              onClick={() => void social.declineOpenWorldInvite(topWorld)}
              className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-zinc-300 text-[11px] font-semibold"
            >
              Ablehnen
            </button>
          </div>
        </div>
      )}

      {topRace && (
        <div className="pointer-events-auto rounded-2xl border border-fuchsia-500/45 bg-[#09070f]/95 backdrop-blur-md p-3 shadow-[0_0_24px_rgba(217,70,239,0.22)]">
          <div className="flex items-start gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-fuchsia-600/25 border border-fuchsia-500/40 flex items-center justify-center shrink-0">
              <Flag className="w-4 h-4 text-fuchsia-300" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-[10px] font-bold uppercase tracking-wider text-fuchsia-300">
                Drag-Race-Einladung
              </div>
              <div className="text-xs font-black text-white truncate">
                @{topRace.fromUsername} · {topRace.trackDistanceM}m
              </div>
              <div className="text-[11px] text-zinc-400 truncate">
                Raum {topRace.roomCode} · {topRace.fromVehicle}
              </div>
            </div>
          </div>
          <div className="flex gap-1.5 mt-2">
            <button
              type="button"
              onClick={async () => {
                const ok = await social.acceptRaceInvite(topRace);
                if (ok) onEnterDragRace();
              }}
              className="flex-1 py-1.5 rounded-lg bg-fuchsia-600 hover:bg-fuchsia-500 text-white text-[11px] font-bold"
            >
              Annehmen
            </button>
            <button
              type="button"
              onClick={() => void social.declineRaceInvite(topRace)}
              className="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-zinc-300 text-[11px] font-semibold"
            >
              Ablehnen
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
