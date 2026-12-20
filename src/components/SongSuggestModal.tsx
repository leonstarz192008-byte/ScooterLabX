import React, { useEffect, useState } from 'react';
import { Disc3, Loader2, Music2, Search, Send, X } from 'lucide-react';
import { SpotifyTrackItem, musicPlayer } from '../audio/musicPlayer';
import { FriendshipDoc, SocialMultiplayerApi } from '../hooks/useSocialMultiplayer';

interface SongSuggestModalProps {
  open: boolean;
  onClose: () => void;
  social: SocialMultiplayerApi;
  initialFriend?: FriendshipDoc | null;
}

export const SongSuggestModal: React.FC<SongSuggestModalProps> = ({
  open,
  onClose,
  social,
  initialFriend = null,
}) => {
  const [selectedFriendUid, setSelectedFriendUid] = useState<string>(initialFriend?.friendUid || '');
  const [tab, setTab] = useState<'spotify' | 'current'>('spotify');
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [results, setResults] = useState<SpotifyTrackItem[]>([]);
  const [selectedTrack, setSelectedTrack] = useState<{
    source: 'spotify' | 'local';
    trackId: string;
    trackUri: string;
    trackTitle: string;
    trackArtist: string;
    coverUrl: string;
  } | null>(null);
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!open) return;
    setSelectedFriendUid(initialFriend?.friendUid || social.friends[0]?.friendUid || '');
    setSearchError(null);
    setMessage('');
    const snap = musicPlayer.getState();
    if (snap.trackTitle) {
      setSelectedTrack({
        source: snap.source,
        trackId: snap.currentTrackId || snap.trackTitle,
        trackUri: snap.source === 'spotify' ? snap.currentTrackId || '' : '',
        trackTitle: snap.trackTitle,
        trackArtist: snap.trackArtist || 'Unbekannter Künstler',
        coverUrl: snap.coverUrl || '',
      });
    } else {
      setSelectedTrack(null);
    }
  }, [open, initialFriend, social.friends]);

  if (!open) return null;

  const musicState = musicPlayer.getState();
  const targetFriend = social.friends.find((f) => f.friendUid === selectedFriendUid) || null;

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = query.trim();
    if (!q) return;
    setSearching(true);
    setSearchError(null);
    const resp = await musicPlayer.searchSpotifyForSuggestion(q);
    setSearching(false);
    if (resp.error) {
      setSearchError(resp.error);
      setResults([]);
    } else {
      setResults(resp.tracks);
      if (resp.tracks.length === 0) {
        setSearchError('Keine Songs gefunden.');
      }
    }
  };

  const handleSend = async () => {
    if (!targetFriend || !selectedTrack) return;
    setSending(true);
    const ok = await social.sendSongSuggestion(targetFriend, {
      ...selectedTrack,
      message,
    });
    setSending(false);
    if (ok) onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/70 backdrop-blur-sm p-3"
      role="dialog"
      aria-modal="true"
      aria-label="Song vorschlagen"
    >
      <div className="w-full max-w-md rounded-2xl border border-purple-500/35 bg-[#09070f] text-zinc-100 shadow-[0_0_40px_rgba(147,51,234,0.28)] overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-purple-500/20 bg-purple-950/20">
          <div className="flex items-center gap-2">
            <Music2 className="w-4 h-4 text-purple-400" />
            <h3 className="text-sm font-black uppercase tracking-wider">Song vorschlagen</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-white/10 text-zinc-400 hover:text-white"
            aria-label="Schließen"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3 max-h-[82vh] overflow-y-auto">
          {/* Recipient */}
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-zinc-400 mb-1">
              An Freund senden
            </label>
            {social.friends.length === 0 ? (
              <div className="rounded-xl border border-amber-500/30 bg-amber-950/20 px-3 py-2 text-xs text-amber-200">
                Du hast noch keine Freunde in deiner Liste. Füge zuerst einen Freund über seinen Benutzernamen hinzu.
              </div>
            ) : (
              <select
                value={selectedFriendUid}
                onChange={(e) => setSelectedFriendUid(e.target.value)}
                className="w-full rounded-xl border border-purple-500/30 bg-[#120d1d] px-3 py-2 text-sm text-white outline-none focus:border-purple-400"
              >
                {social.friends.map((f) => (
                  <option key={f.friendUid} value={f.friendUid}>
                    @{f.friendUsername} ({f.online ? 'Online' : 'Offline'})
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* Source tabs */}
          <div className="flex gap-1.5 p-1 rounded-xl bg-white/[0.04] border border-white/10">
            <button
              type="button"
              onClick={() => setTab('spotify')}
              className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition ${
                tab === 'spotify'
                  ? 'bg-purple-600 text-white shadow'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              Spotify-Suche
            </button>
            <button
              type="button"
              onClick={() => setTab('current')}
              className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition ${
                tab === 'current'
                  ? 'bg-purple-600 text-white shadow'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              Aktuell / MP3
            </button>
          </div>

          {tab === 'spotify' ? (
            <div className="space-y-2">
              <form onSubmit={handleSearch} className="flex gap-2">
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Songtitel oder Künstler suchen…"
                  className="flex-1 rounded-xl border border-purple-500/30 bg-[#120d1d] px-3 py-2 text-sm text-white placeholder-zinc-500 outline-none focus:border-purple-400"
                />
                <button
                  type="submit"
                  disabled={searching || !query.trim()}
                  className="px-3 py-2 rounded-xl bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1"
                >
                  {searching ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
                </button>
              </form>
              {searchError && (
                <p className="text-[11px] text-amber-300">{searchError}</p>
              )}
              <div className="max-h-40 overflow-y-auto space-y-1.5">
                {results.map((t) => {
                  const isSel = selectedTrack?.trackId === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() =>
                        setSelectedTrack({
                          source: 'spotify',
                          trackId: t.id,
                          trackUri: t.uri,
                          trackTitle: t.name,
                          trackArtist: t.artists,
                          coverUrl: t.albumArtUrl || '',
                        })
                      }
                      className={`w-full flex items-center gap-2.5 p-2 rounded-xl border text-left transition ${
                        isSel
                          ? 'border-purple-400 bg-purple-600/20'
                          : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.07]'
                      }`}
                    >
                      {t.albumArtUrl ? (
                        <img src={t.albumArtUrl} alt="" className="w-9 h-9 rounded-lg object-cover shrink-0" />
                      ) : (
                        <div className="w-9 h-9 rounded-lg bg-purple-950/60 flex items-center justify-center shrink-0">
                          <Disc3 className="w-4 h-4 text-purple-300" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-bold truncate">{t.name}</div>
                        <div className="text-[11px] text-zinc-400 truncate">{t.artists}</div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="space-y-1.5 max-h-44 overflow-y-auto">
              {musicState.trackTitle && (
                <button
                  type="button"
                  onClick={() =>
                    setSelectedTrack({
                      source: musicState.source,
                      trackId: musicState.currentTrackId || musicState.trackTitle || '',
                      trackUri: musicState.source === 'spotify' ? musicState.currentTrackId || '' : '',
                      trackTitle: musicState.trackTitle || '',
                      trackArtist: musicState.trackArtist || 'Unbekannter Künstler',
                      coverUrl: musicState.coverUrl || '',
                    })
                  }
                  className="w-full flex items-center gap-2.5 p-2.5 rounded-xl border border-purple-500/40 bg-purple-950/25 text-left"
                >
                  <Music2 className="w-4 h-4 text-purple-300 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="text-[10px] font-bold uppercase text-purple-300">Läuft gerade</div>
                    <div className="text-xs font-bold truncate">{musicState.trackTitle}</div>
                    <div className="text-[11px] text-zinc-400 truncate">{musicState.trackArtist}</div>
                  </div>
                </button>
              )}
              {musicState.localTracks.map((lt) => {
                const isSel = selectedTrack?.trackId === lt.id;
                return (
                  <button
                    key={lt.id}
                    type="button"
                    onClick={() =>
                      setSelectedTrack({
                        source: 'local',
                        trackId: lt.id,
                        trackUri: '',
                        trackTitle: lt.title,
                        trackArtist: lt.artist,
                        coverUrl: '',
                      })
                    }
                    className={`w-full flex items-center gap-2.5 p-2 rounded-xl border text-left transition ${
                      isSel
                        ? 'border-purple-400 bg-purple-600/20'
                        : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.07]'
                    }`}
                  >
                    <Disc3 className="w-4 h-4 text-zinc-400 shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-bold truncate">{lt.title}</div>
                      <div className="text-[11px] text-zinc-400 truncate">{lt.artist} · MP3</div>
                    </div>
                  </button>
                );
              })}
              {!musicState.trackTitle && musicState.localTracks.length === 0 && (
                <p className="text-xs text-zinc-400 py-3 text-center">
                  Kein aktiver Song und keine lokalen MP3-Dateien vorhanden. Nutze die Spotify-Suche oben.
                </p>
              )}
            </div>
          )}

          {/* Selected preview */}
          {selectedTrack && (
            <div className="rounded-xl border border-purple-500/35 bg-purple-950/20 px-3 py-2 text-xs">
              <div className="text-[10px] font-bold uppercase tracking-wider text-purple-300">
                Ausgewählt ({selectedTrack.source === 'spotify' ? 'Spotify' : 'MP3'})
              </div>
              <div className="font-bold text-white truncate">{selectedTrack.trackTitle}</div>
              <div className="text-zinc-400 truncate">{selectedTrack.trackArtist}</div>
            </div>
          )}

          {/* Optional message */}
          <div>
            <label className="block text-[10px] font-bold uppercase tracking-wider text-zinc-400 mb-1">
              Nachricht (optional)
            </label>
            <input
              type="text"
              maxLength={220}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="z.B. Perfekt für das nächste Drag Race!"
              className="w-full rounded-xl border border-purple-500/30 bg-[#120d1d] px-3 py-2 text-sm text-white placeholder-zinc-500 outline-none focus:border-purple-400"
            />
          </div>

          <p className="text-[10px] text-zinc-400">
            Hinweis: Dein Freund erhält eine unaufdringliche Benachrichtigung. Seine Musik wird niemals automatisch unterbrochen.
          </p>

          <button
            type="button"
            disabled={!targetFriend || !selectedTrack || sending}
            onClick={() => void handleSend()}
            className="w-full py-2.5 rounded-xl bg-gradient-to-r from-purple-600 to-fuchsia-600 hover:from-purple-500 hover:to-fuchsia-500 disabled:opacity-45 text-white text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2"
          >
            {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            Vorschlag senden
          </button>
        </div>
      </div>
    </div>
  );
};
