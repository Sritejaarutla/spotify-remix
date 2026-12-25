import { useRef, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { useNavigate } from 'react-router-dom';
import { errorText, useAddTrackMutation, useCreatePlaylistMutation, useLikeMutation, useMeQuery, usePlaylistsQuery } from '../store/api.js';
import { currentTrack, playFrom, playNext, setPlaying } from '../store/player.js';
import { isGuest, setNotice, suggest } from '../store/room.js';
import { TrackCover } from './Cover.jsx';
import { Icon } from './Icon.jsx';

export const clock = (s) => `${Math.floor((s || 0) / 60)}:${String(Math.floor((s || 0) % 60)).padStart(2, '0')}`;

export function usePlay(tracks) {
  const dispatch = useDispatch();
  const guest = useSelector(isGuest);
  const current = useSelector(currentTrack);
  const playing = useSelector((s) => s.player.playing);
  return {
    current: current?.id,
    playing,
    play(track) {
      if (guest) dispatch(track.source === 'library' ? suggest(track) : setNotice('Only library tracks can play in a room'));
      else if (current?.id === track.id) dispatch(setPlaying(!playing));
      else dispatch(playFrom({ tracks, track }));
    },
  };
}

export function LikeButton({ track }) {
  const { data: user } = useMeQuery();
  const [like, { isLoading }] = useLikeMutation();
  const navigate = useNavigate();
  if (track.source === 'spotify') return null;
  const on = !!user?.likes.includes(track.id);
  return (
    <button className={`icon like${on ? ' on' : ''}`} aria-pressed={on} aria-label={`Like ${track.title}`} disabled={isLoading}
      onClick={() => (user ? like({ id: track.id, on: !on }) : navigate('/sign-in'))}><Icon name="heart" outline={!on} size={20} /></button>
  );
}

function Menu({ track }) {
  const { data: user } = useMeQuery();
  const { data: lists } = usePlaylistsQuery();
  const [add] = useAddTrackMutation();
  const [create] = useCreatePlaylistMutation();
  const guest = useSelector(isGuest);
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const box = useRef(null);
  const close = () => { box.current.open = false; };
  const what = track.spotifyId ? { spotifyId: track.spotifyId } : { track: track.id };

  async function addTo(id, name) {
    close();
    const { error } = await add({ id, ...what });
    dispatch(setNotice(error ? errorText(error) : `Added to ${name}`));
  }
  async function addToNew() {
    if (!user) return navigate('/sign-in');
    const { data, error } = await create({ name: `${track.title} mix`.slice(0, 80) });
    return error ? dispatch(setNotice(errorText(error))) : addTo(data.id, data.name);
  }
  return (
    <details className="menu" ref={box} onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && close()}
      onKeyDown={(e) => { if (e.key === 'Escape') { close(); box.current.firstChild.focus(); } }}>
      <summary className="icon" aria-label={`More for ${track.title}`}><Icon name="more" size={20} /></summary>
      <div tabIndex={-1}>
        {track.source === 'library' && !guest && <button onClick={() => { close(); dispatch(playNext(track)); }}>Play next</button>}
        {track.source === 'library' && guest && <button onClick={() => { close(); dispatch(suggest(track)); }}>Suggest to the host</button>}
        {lists?.mine.map((p) => <button key={p.id} onClick={() => addTo(p.id, p.name)}>Add to {p.name}</button>)}
        <button onClick={addToNew}>Add to a new playlist</button>
      </div>
    </details>
  );
}

export function TrackList({ tracks, onRemove, onMove }) {
  const { current, playing, play } = usePlay(tracks);
  const [drag, setDrag] = useState(null);
  return (
    <ol className="tracks">
      {tracks.map((t, i) => {
        const active = current === t.id;
        return (
          <li key={t.id} className={active ? 'active' : ''} draggable={!!onMove} data-over={drag !== null && drag !== i ? '' : undefined}
            onDragStart={() => setDrag(i)} onDragEnd={() => setDrag(null)}
            onDragOver={(e) => drag !== null && e.preventDefault()}
            onDrop={() => { if (drag !== null && drag !== i) onMove(drag, i); setDrag(null); }}>
            <button className="hit" onClick={() => play(t)} aria-label={`${active && playing ? 'Pause' : 'Play'} ${t.title} by ${t.artist}`}>
              <span className="sleeve"><TrackCover track={t} /><Icon name={active && playing ? 'pause' : 'play'} size={20} /></span>
              <span className="names"><strong>{t.title}</strong><small>{t.artist}</small></span>
            </button>
            <span className="genre">{t.source === 'spotify' ? 'Spotify' : t.genre}</span>
            <span className="length">{clock(t.duration)}</span>
            <LikeButton track={t} />
            {onMove && (
              <span className="moves">
                <button className="icon" disabled={i === 0} aria-label={`Move ${t.title} up`} onClick={() => onMove(i, i - 1)}><Icon name="up" size={15} /></button>
                <button className="icon" disabled={i === tracks.length - 1} aria-label={`Move ${t.title} down`} onClick={() => onMove(i, i + 1)}><Icon name="down" size={15} /></button>
              </span>
            )}
            {onRemove && <button className="icon" aria-label={`Remove ${t.title}`} onClick={() => onRemove(t.id)}><Icon name="close" size={18} /></button>}
            <Menu track={t} />
          </li>
        );
      })}
    </ol>
  );
}

export function TrackTiles({ tracks }) {
  const { current, playing, play } = usePlay(tracks);
  return (
    <div className="tiles">
      {tracks.map((t) => (
        <button key={t.id} className="tile" onClick={() => play(t)} aria-label={`${current === t.id && playing ? 'Pause' : 'Play'} ${t.title} by ${t.artist}`}>
          <span className="sleeve"><TrackCover track={t} /><Icon name={current === t.id && playing ? 'pause' : 'play'} size={34} /></span>
          <strong>{t.title}</strong>
          <small>{t.because ? `Because you like ${t.because}` : t.artist}</small>
        </button>
      ))}
    </div>
  );
}
